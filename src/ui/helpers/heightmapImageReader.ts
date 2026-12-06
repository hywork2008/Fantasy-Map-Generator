import type { HeightmapImageReader } from "@/generators/heightmap-generator";

/** Browser reader for precreated heightmap images: draws the image to a canvas of the grid's size. */
export const readHeightmapImageWithCanvas: HeightmapImageReader = (url, width, height) =>
  new Promise((resolve, reject) => {
    // create canvas where 1px corresponds to a cell
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    canvas.width = width;
    canvas.height = height;

    const img = new Image();
    const cleanUp = () => {
      canvas.remove();
      img.remove();
    };
    img.onload = () => {
      if (!ctx) {
        cleanUp();
        reject(new Error("Could not get canvas context"));
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      const { data } = ctx.getImageData(0, 0, width, height);
      cleanUp();
      resolve(data);
    };
    img.onerror = () => {
      cleanUp();
      reject(new Error(`Cannot load heightmap image ${url}`));
    };
    img.src = url;
  });
