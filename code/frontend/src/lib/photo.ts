/**
 * A chosen image as a square JPEG data URL of at most `size` px: small enough to upload,
 * cropped to the centre for the round avatars. Throws when the file is not an image.
 */
export async function toPhoto(file: File, size = 512): Promise<string> {
  const image = await createImageBitmap(file);
  const side = Math.min(image.width, image.height);
  const out = Math.min(size, side);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = out;
  canvas.getContext("2d")!.drawImage(
    image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, out, out,
  );
  image.close();
  return canvas.toDataURL("image/jpeg", 0.85);
}
