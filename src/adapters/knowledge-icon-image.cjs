'use strict';

const { crc32, deflateSync } = require('node:zlib');
const { fail } = require('../core/domain.cjs');
const { imageExtension } = require('./image-generation.cjs');

const purple = [0x65, 0x4a, 0xff];
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function chunk(type, data) {
 const result = Buffer.alloc(data.length + 12);
 result.writeUInt32BE(data.length);
 result.write(type, 4, 4, 'ascii');
 data.copy(result, 8);
 result.writeUInt32BE(crc32(result.subarray(4, 8 + data.length)), 8 + data.length);
 return result;
}

function purplePng(width, height, alpha) {
 const header = Buffer.alloc(13);
 header.writeUInt32BE(width);
 header.writeUInt32BE(height, 4);
 header[8] = 8;
 header[9] = 6;
 const stride = width * 4 + 1;
 const pixels = Buffer.alloc(height * stride);
 for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
   const opacity = alpha[y * width + x];
   if (!opacity) continue;
   const offset = y * stride + x * 4 + 1;
   pixels[offset] = purple[0];
   pixels[offset + 1] = purple[1];
   pixels[offset + 2] = purple[2];
   pixels[offset + 3] = opacity;
  }
 }
 return Buffer.concat([pngSignature, chunk('IHDR', header), chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))]);
}

function maskQuality(alpha, width, height) {
 let solid = 0, clear = 0, border = 0, clearBorder = 0;
 for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
   const opacity = alpha[y * width + x];
   if (opacity >= 160) solid++;
   if (opacity <= 8) clear++;
   if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
    border++;
    if (opacity <= 8) clearBorder++;
   }
  }
 }
 return solid >= alpha.length * .002 && clear >= alpha.length * .10 && clearBorder >= border * .80;
}

function purpleMask(nativeImage, bitmap, width, height) {
 // Electron's raw bitmap channel order can vary by platform. Detect it with
 // a known opaque color before comparing any of the generated image pixels.
 const sample = nativeImage.createFromBuffer(purplePng(1, 1, [255])).toBitmap();
 const redIndex = sample[0] === purple[0] && sample[2] === purple[2] ? 0 :
  sample[2] === purple[0] && sample[0] === purple[2] ? 2 : -1;
 if (redIndex < 0 || sample[1] !== purple[1] || sample[3] !== 255) return null;
 const blueIndex = 2 - redIndex;
 const scores = new Uint8Array(width * height);
 const histogram = new Uint32Array(256);
 let otherColor = 0;
 for (let i = 0; i < scores.length; i++) {
  const offset = i * 4;
  const red = bitmap[offset + redIndex], green = bitmap[offset + 1], blue = bitmap[offset + blueIndex];
  const chroma = Math.max(red, green, blue) - Math.min(red, green, blue);
  if (blue >= red + 12 && red >= green - 4) {
   scores[i] = blue - green;
   histogram[scores[i]]++;
  } else if (chroma > 36) otherColor++;
 }
 // A strong secondary color may be a foreground detail or a colored backdrop.
 // Leave such images unmodified so a guessed mask cannot damage the icon.
 if (otherColor > scores.length * .025) return null;
 let peak = 255, votes = Math.ceil(scores.length * .004);
 while (peak > 0 && (votes -= histogram[peak]) > 0) peak--;
 if (peak < 82) return null;
 const cutoff = Math.max(32, peak * .52), solid = peak * .90;
 for (let i = 0; i < scores.length; i++) {
  scores[i] = Math.round(255 * Math.min(1, Math.max(0, (scores[i] - cutoff) / (solid - cutoff))));
 }
 return maskQuality(scores, width, height) ? scores : null;
}

function normalizeKnowledgeIcon(nativeImage, bytes) {
 if (!imageExtension(bytes)) fail('IMAGE', '图标格式或尺寸无效。');
 const image = nativeImage.createFromBuffer(bytes);
 if (image.isEmpty()) fail('IMAGE', '图标无法解码。');
 const { width, height } = image.getSize();
 const bitmap = image.toBitmap();
 if (bitmap.length !== width * height * 4) fail('IMAGE', '图标像素格式无法验证。');
 let alpha = Uint8Array.from({ length: width * height }, (_, i) => bitmap[i * 4 + 3]);
 if (!maskQuality(alpha, width, height)) alpha = purpleMask(nativeImage, bitmap, width, height);
 if (!alpha) fail('IMAGE_BACKGROUND', '无法可靠分离图标与背景。请使用清晰的紫色图形和透明或灰白背景重新生成。');
 return purplePng(width, height, alpha);
}

module.exports = { normalizeKnowledgeIcon };
