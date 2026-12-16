import { MAX_CHILD_PHOTO_BYTES } from "@familycradle/shared";

const photoCache = new Map<string, string | null>();
const inflightRequests = new Map<string, Promise<string | null>>();

export function getCachedChildPhoto(
  cacheKey: string,
): string | null | undefined {
  return photoCache.get(cacheKey);
}

export function setCachedChildPhoto(cacheKey: string, dataUrl: string | null) {
  photoCache.set(cacheKey, dataUrl);
}

export function clearChildPhotoCache(childId?: string) {
  if (!childId) {
    photoCache.clear();
    return;
  }
  for (const key of photoCache.keys()) {
    if (key.startsWith(`${childId}:`)) {
      photoCache.delete(key);
    }
  }
}

export async function fetchChildPhotoDataUrl(
  childId: string,
  versionTag?: string | null,
): Promise<string | null> {
  const key = `${childId}:${versionTag ?? "v0"}`;
  if (photoCache.has(key)) {
    return photoCache.get(key) ?? null;
  }
  const existing = inflightRequests.get(key);
  if (existing) return existing;

  const promise = fetch(`/api/children/${childId}/photo`, {
    credentials: "include",
  })
    .then(async (res) => {
      if (!res.ok) {
        photoCache.set(key, null);
        return null;
      }
      const payload = (await res.json()) as { photoBase64?: string };
      if (!payload.photoBase64) {
        photoCache.set(key, null);
        return null;
      }
      const dataUrl = `data:image/jpeg;base64,${payload.photoBase64}`;
      photoCache.set(key, dataUrl);
      return dataUrl;
    })
    .catch(() => null)
    .finally(() => {
      inflightRequests.delete(key);
    });

  inflightRequests.set(key, promise);
  return promise;
}

export async function encodeChildAvatarPhoto(file: File): Promise<string> {
  if (!file.type.startsWith("image/") || file.size > 15 * 1024 * 1024) {
    throw new Error("Invalid image file");
  }
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string"
        ? resolve(reader.result)
        : reject(new Error("Could not read image"));
    reader.onerror = () => reject(new Error("Could not read image"));
    reader.readAsDataURL(file);
  });

  const image = new Image();
  image.src = rawDataUrl;
  await image.decode();

  if (!image.naturalWidth || !image.naturalHeight) {
    throw new Error("Invalid image dimensions");
  }

  const size = 256;
  const side = Math.min(image.naturalWidth, image.naturalHeight);
  const sx = Math.floor((image.naturalWidth - side) / 2);
  const sy = Math.floor((image.naturalHeight - side) / 2);

  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unsupported");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, size, size);
  ctx.drawImage(image, sx, sy, side, side, 0, 0, size, size);

  for (const quality of [0.82, 0.68, 0.52, 0.38]) {
    const encoded = canvas.toDataURL("image/jpeg", quality);
    if (!encoded.startsWith("data:image/jpeg;base64,")) continue;
    const base64 = encoded.slice("data:image/jpeg;base64,".length);
    const bytes =
      (base64.length * 3) / 4 -
      (base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0);
    if (bytes <= MAX_CHILD_PHOTO_BYTES) return base64;
  }
  throw new Error("Photo too large after compression");
}
