/** True when the first bytes are a genuine file of that content type (PDF "%PDF-", JPEG, PNG, GIF, WebP signatures). */
export function matchesSignature(contentType: string, head: Buffer): boolean {
  const starts = (bytes: readonly number[], offset = 0): boolean => head.length >= offset + bytes.length && bytes.every((b, i) => head[offset + i] === b);
  switch (contentType) {
    case 'application/pdf':
      return starts([0x25, 0x50, 0x44, 0x46, 0x2d]);
    case 'image/jpeg':
      return starts([0xff, 0xd8, 0xff]);
    case 'image/png':
      return starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case 'image/gif':
      return starts([0x47, 0x49, 0x46, 0x38, 0x37, 0x61]) || starts([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);
    case 'image/webp':
      return starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8);
    default:
      return false;
  }
}
