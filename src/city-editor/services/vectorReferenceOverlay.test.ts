import { describe, expect, it } from "vitest";
import { createVectorDocument } from "@/city-editor/generators/vector/document";
import {
  buildGoogleEarthUrl,
  buildGoogleMapsSatelliteUrl,
  imageWorldDimensionsMeters,
  latLonToLocalMeters,
  localMetersToLatLon,
  metersPerPixelAtZoom,
  parseSvgViewBox,
  resolveReferenceOrigin,
  svgMetersPerPixel,
  viewBoxForGoogleZoom,
  zoomForMetersPerPixel
} from "./vectorReferenceOverlay";

describe("vectorReferenceOverlay", () => {
  it("round-trips local meters to WGS84 lat/lon around Alhambra", () => {
    const lat0 = 37.17634;
    const lon0 = -3.58821;
    const target = localMetersToLatLon(lat0, lon0, 250, -140);
    const [east, north] = latLonToLocalMeters(lat0, lon0, target.lat, target.lon);
    expect(east).toBeCloseTo(250, 2);
    expect(north).toBeCloseTo(-140, 2);
  });

  it("round-trips Web Mercator metersPerPixel and Google Maps zoom level", () => {
    const lat = 37.17634;
    const mpp = metersPerPixelAtZoom(lat, 18);
    expect(mpp).toBeGreaterThan(0.4);
    expect(mpp).toBeLessThan(0.55);
    expect(zoomForMetersPerPixel(lat, mpp)).toBeCloseTo(18, 6);
  });

  it("builds a Google Maps satellite URL with clamped zoom", () => {
    expect(buildGoogleMapsSatelliteUrl(37.17634, -3.58821, 18.25)).toBe(
      "https://www.google.com/maps/@37.176340,-3.588210,18.25z/data=!3m1!1e3"
    );
    expect(buildGoogleMapsSatelliteUrl(37.17634, -3.58821, 30)).toContain(",22.00z/");
  });

  it("builds a Google Earth Web URL with altitude and clamped camera distance", () => {
    expect(buildGoogleEarthUrl(37.17634, -3.58821, 960, 780.6)).toBe(
      "https://earth.google.com/web/@37.176340,-3.588210,781a,960d,35y,0h,0t,0r"
    );
    expect(buildGoogleEarthUrl(37.17634, -3.58821, 10)).toContain(",0a,50d,");
  });

  it("computes a square SVG viewBox matching Google Maps zoom while preserving center", () => {
    const current = parseSvgViewBox("-600 -600 1200 1200")!;
    const next = viewBoxForGoogleZoom(current, 37.17634, 18, 1000, 800, 1200);
    expect(next.x + next.width / 2).toBeCloseTo(0, 6);
    expect(next.y + next.height / 2).toBeCloseTo(0, 6);
    const actualMpp = svgMetersPerPixel(next, 1000, 800);
    expect(zoomForMetersPerPixel(37.17634, actualMpp)).toBeCloseTo(18, 4);
  });

  it("scales imported screenshot pixels to world meters accounting for pixelRatio", () => {
    const dims1x = imageWorldDimensionsMeters(800, 600, 37.17634, 18, 1);
    const dims2x = imageWorldDimensionsMeters(1600, 1200, 37.17634, 18, 2);
    expect(dims2x.widthMeters).toBeCloseTo(dims1x.widthMeters, 6);
    expect(dims2x.heightMeters).toBeCloseTo(dims1x.heightMeters, 6);
  });

  it("resolves built-in castle reference origin including frameOffsetMeters", () => {
    const alhambra = createVectorDocument("castle-reference:alhambra");
    const origin = resolveReferenceOrigin(alhambra);
    expect(origin?.lat).toBeCloseTo(37.17634, 5);
    expect(origin?.lon).toBeCloseTo(-3.58821, 5);
    expect(origin?.label).toBe("Alhambra");

    const edinburgh = createVectorDocument("castle-reference:edinburgh");
    const edOrigin = resolveReferenceOrigin(edinburgh);
    // Edinburgh frame center is shifted 300 m east of castle center (-3.20073)
    expect(edOrigin!.lon).toBeGreaterThan(-3.20073);
  });
});
