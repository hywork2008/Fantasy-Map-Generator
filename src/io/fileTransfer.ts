import { mapName } from "@/simulation/mapOptions";
import { createObjectURL, revokeObjectURL } from "@/utils/urlUtils";

/** File name and browser download/upload helpers shared by the save, export and editor paths. */
export function getFileName(dataType?: string, nameSeparator = " "): string {
  const pad = (n: number) => (n < 10 ? `0${n}` : String(n));
  // An empty name would start the file name with a space, which browsers
  // replace with "_" (archives saved before mapName was stored load empty).
  const name = mapName().trim() || "Map";
  const type = dataType ? `${dataType} ` : "";
  const date = new Date();
  const dateString = [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    pad(date.getHours()),
    pad(date.getMinutes())
  ].join("-");
  return `${name}${nameSeparator}${type}${dateString}`;
}

export function downloadFile(data: string | Blob, name: string, type = "text/plain"): void {
  const dataBlob = data instanceof Blob ? data : new Blob([data], { type });
  const url = createObjectURL(dataBlob);
  const link = document.createElement("a");
  link.download = name;
  link.href = url;
  link.click();
  revokeObjectURL(url, 2000);
}

export function uploadFile(el: HTMLInputElement, callback: (data: string) => void): void {
  const fileReader = new FileReader();
  fileReader.readAsText(el.files![0], "UTF-8");
  el.value = "";
  fileReader.onload = loaded => callback((loaded.target as FileReader).result as string);
}
