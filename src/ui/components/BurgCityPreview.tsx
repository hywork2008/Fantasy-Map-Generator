import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { burgEditorActions } from "@/controllers/burg-editor";
import { getHandoffSiteDescriptor } from "@/services/burgSiteDescriptor";
import { useAppPreferences } from "@/store/appPreferencesState";
import type { BurgData } from "@/store/burgEditorState";
import { CityPreviewViewport } from "./CityPreviewViewport";

/** A map multiplier no town's generation range exceeds: the preview's town is generated and kept on its whole range
 * (`frameScale`, docs/plan/ce-meshless-widened-frame.md §12). */
const PREVIEW_WHOLE_RANGE = 1e6;

export function BurgCityPreview({ burgData }: { burgData: BurgData }) {
  const { t } = useTranslation();
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const imageTiming = useRef<{
    url: string;
    started: number;
    imageStarted: number;
    timings: Record<string, number>;
  } | null>(null);

  const [progress, setProgress] = useState<
    import("@/city-editor/services/vectorGenerationWorkerClient").VectorGenerationProgress | null
  >(null);
  const [snapshot, setSnapshot] = useState<string | null>(null);
  // The town generated whole on its generation range; the preview shows the part about its wall (plan §12).
  const [generated, setGenerated] = useState<{
    document: import("@/city-editor/types/vector/document").VectorCityDocument;
    started: number;
    timings: Record<string, number>;
  } | null>(null);
  const wallScale = useAppPreferences(state => state.cityPreviewWallScale);
  useEffect(() => {
    try {
      const began = performance.now();
      // The window FMG hands the city over to City Editor with, so the preview is the town CE opens.
      const site = getHandoffSiteDescriptor(burgData.id);
      if (!site) throw new Error("Missing city site");
      setSnapshot(JSON.stringify({ site, generator: "meshless", preview: 2, attempt }));
      console.debug("[City preview] descriptor", { elapsedMs: performance.now() - began });
    } catch (error) {
      console.error("[City preview] Cannot build descriptor", error);
      setSnapshot(null);
      setGenerated(null);
      setUrl(null);
      imageTiming.current = null;
      setFailed(true);
    }
  }, [burgData, attempt]);

  // Stable generation input, independent of the BurgData object's identity.
  useEffect(() => {
    if (snapshot === null) return;
    const inputSnapshot = snapshot;
    let disposed = false;
    let cancel: (() => void) | undefined;
    setGenerated(null);
    setUrl(null);
    setFailed(false);
    setProgress(null);
    const started = performance.now();
    const timings: Record<string, number> = {};

    async function generate() {
      const [
        { parseDescriptor, shareFromDescriptor },
        { createGridDocument, descriptorFrameGridOptions, seaPortShoreDistanceMeters },
        { defaultGenerationSettings },
        { vectorHandoffSettings },
        { defaultVectorCityChoices, vectorCityRequest },
        { startVectorGeneration }
      ] = await Promise.all([
        import("@/city-editor/services/io/incomingCity"),
        import("@/city-editor/generators/document"),
        import("@/city-editor/generators/generation/settings"),
        import("@/city-editor/generators/vector/generation/handoffSettings"),
        import("@/city-editor/generators/vector/generation/editorCity"),
        import("@/city-editor/services/vectorGenerationWorkerClient")
      ]);
      if (disposed) return;
      const inputStarted = performance.now();
      const descriptor = parseDescriptor(JSON.stringify(JSON.parse(inputSnapshot).site));
      if (!descriptor) throw new Error("Missing city site");
      const share = shareFromDescriptor(descriptor);
      if (!share.descriptor) throw new Error("Missing city site");
      // The frame CE opens the site in: the meshless editor plans its city in it (P9k-1).
      const { frame } = createGridDocument({
        size: share.size,
        grid: share.grid,
        seed: share.gridSeed ?? share.seed,
        hexSizeMeters: share.hexSizeMeters,
        patchParams: share.patchParams,
        ...descriptorFrameGridOptions(
          share.descriptor.frame,
          share.descriptor.burg.waterAccess?.port.river === true,
          share.descriptor.burg.riverPlacement?.bankDistanceMeters,
          seaPortShoreDistanceMeters(share.descriptor)
        ),
        measureBlockSize: share.measureBlockSize === true,
        biome: share.descriptor.biome
      });
      // The settings and choices CE opens an FMG city with in the meshless editor, which generates it at once.
      const editorInput = {
        seed: share.seed,
        frame,
        // Its map is its whole generation range: the preview cuts its own view from it (plan §12). The town is the
        // same on any map (plan §10).
        frameScale: PREVIEW_WHOLE_RANGE,
        settings: {
          ...defaultGenerationSettings(),
          buildingPattern: "legacy" as const,
          // CE opens with population facilities (its page defaults, which the handoff keeps), so the preview does too.
          facilityLayout: "population" as const,
          ...structuredClone(share.settings),
          descriptor: share.descriptor,
          ...vectorHandoffSettings(share.descriptor, share.settings)
        }
      };
      const { source, task } = vectorCityRequest(editorInput, defaultVectorCityChoices(editorInput), () => {
        throw new Error("Missing city site");
      });
      timings.input = performance.now() - inputStarted;
      if (disposed) return;
      const workerStarted = performance.now();
      // The preview shows the town without its open land (ce-meshless-deferred-land-use.md §4.4).
      const job = startVectorGeneration(source, { ...task, landUse: false }, undefined, value => {
        if (!disposed) setProgress(value);
      });
      cancel = job.cancel;
      const result = await job.result;
      if (disposed) return;
      timings.worker = performance.now() - workerStarted;
      if (!result) throw new Error("City generation failed");
      setGenerated({ document: result.document, started, timings });
    }
    void generate().catch(error => {
      if (!disposed) {
        console.error("[City preview] Generation failed", error);
        setFailed(true);
      }
    });
    return () => {
      disposed = true;
      cancel?.();
    };
  }, [snapshot]);

  // The view about the town's wall, cut from the town generated on its range: a new range draws again, no more.
  useEffect(() => {
    if (!generated) return;
    let disposed = false;
    let imageUrl: string | undefined;
    async function draw() {
      if (!generated) return;
      const [{ cropVectorCityToMap, vectorWallViewMeters }, { serializeVectorSvg }] = await Promise.all([
        import("@/city-editor/generators/vector/generation/mapCrop"),
        import("@/city-editor/services/io/vector/exports")
      ]);
      if (disposed) return;
      const timings = { ...generated.timings },
        svgStarted = performance.now(),
        whole = generated.document,
        view = vectorWallViewMeters(whole, wallScale),
        document =
          view < whole.frame.extentMeters - 0.5
            ? cropVectorCityToMap({ ...whole, frame: { ...whole.frame, mapExtentMeters: view } })
            : whole;
      const svg = serializeVectorSvg(document);
      timings.svg = performance.now() - svgStarted;
      timings.total = performance.now() - generated.started;
      console.debug("[City preview] timings", { ...timings, viewMeters: view, svgBytes: new Blob([svg]).size });
      imageUrl = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
      imageTiming.current = { url: imageUrl, started: generated.started, imageStarted: performance.now(), timings };
      setUrl(imageUrl);
    }
    void draw().catch(error => {
      if (!disposed) {
        console.error("[City preview] Drawing failed", error);
        setFailed(true);
      }
    });
    return () => {
      disposed = true;
      if (imageUrl) URL.revokeObjectURL(imageUrl);
    };
  }, [generated, wallScale]);

  return (
    <div id="burgCityPreview" style={{ width: "min(560px, 42vw)" }}>
      {url ? (
        <>
          <p>{t("dialogs.burgEditor.previewCityEditor")}</p>
          <CityPreviewViewport
            url={url}
            alt={t("dialogs.burgEditor.previewAriaLabel")}
            onLoad={() => {
              const measured = imageTiming.current;
              if (measured?.url === url)
                console.debug("[City preview] image-ready", {
                  ...measured.timings,
                  imageMs: performance.now() - measured.imageStarted,
                  totalMs: performance.now() - measured.started
                });
            }}
            onError={() => {
              if (imageTiming.current?.url === url) {
                URL.revokeObjectURL(url);
                imageTiming.current = null;
                setUrl(null);
                setFailed(true);
              }
            }}
          />
        </>
      ) : (
        <p role="status">
          {t(failed ? "dialogs.burgEditor.previewError" : "dialogs.burgEditor.previewLoading")}
          {!failed && progress
            ? ` · ${t(`cityEditor.vector.generation.progress.${progress.phase}`)}${progress.total === undefined ? "" : ` (${progress.completed ?? 0}/${progress.total})`}`
            : ""}
        </p>
      )}
      {failed && (
        <button type="button" onClick={() => setAttempt(value => value + 1)}>
          {t("dialogs.burgEditor.previewRetry")}
        </button>
      )}
      <button type="button" onClick={() => burgEditorActions.openCityEditor()}>
        {t("dialogs.burgEditor.previewCityEditor")}
      </button>
    </div>
  );
}
