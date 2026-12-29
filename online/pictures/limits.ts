// The numbers of the pictures feature. Change them here only.
export const limits = {
  // All pictures on the site together.
  total: 2000,
  // Pictures of one relative. The owner may fill the site.
  each: 300,
  uploadsPerHour: 100,
  // Changes of text, names and deletions, per person.
  editsPerHour: 600,
  fileBytes: 8_000_000,
  thumbBytes: 300_000,
  // Longest side in pixels. The browser shrinks to this, the server refuses anything larger.
  side: 3000,
  thumbSide: 480,
  portraitSide: 320,
  tagsPerPicture: 80,
  year: 40,
  text: 2000,
};
// The multipart envelope and the text fields need a little room beside the two files.
export const uploadBody = limits.fileBytes + limits.thumbBytes + 100_000;
