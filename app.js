"use strict";

const LETTER = { width: 8.5, height: 11, dpi: 300 };
const PAGE = { width: Math.round(LETTER.width * LETTER.dpi), height: Math.round(LETTER.height * LETTER.dpi) };
const CAPTION_FONTS = {
  serif: 'Georgia, "Times New Roman", serif',
  sans: 'system-ui, sans-serif',
  mono: '"Courier New", monospace',
};
const GRID = {
  1: { columns: 1, rows: 1 },
  2: { columns: 1, rows: 2 },
  4: { columns: 2, rows: 2 },
  6: { columns: 2, rows: 3 },
  9: { columns: 3, rows: 3 },
};
const elements = {
  photoInput: document.querySelector("#photo-input"),
  choosePhotos: document.querySelector("#choose-photos-button"),
  photoCount: document.querySelector("#photo-count"),
  photoList: document.querySelector("#photo-list"),
  count: document.querySelector("#count-select"),
  lutAmount: document.querySelector("#lut-amount"),
  lutAmountLabel: document.querySelector("#lut-amount-label"),
  border: document.querySelector("#border-toggle"),
  lutInput: document.querySelector("#lut-input"),
  presetGrid: document.querySelector("#preset-grid"),
  metadata: [...document.querySelectorAll(".metadata-options input")],
  captionFont: document.querySelector("#caption-font"),
  captionPlacement: document.querySelector("#caption-placement"),
  captionColor: document.querySelector("#caption-color"),
  captionStylePreview: document.querySelector("#caption-style-preview"),
  captionStylePreviewText: document.querySelector("#caption-style-preview-text"),
  cropPhoto: document.querySelector("#crop-photo-select"),
  cropX: document.querySelector("#crop-x"),
  cropXLabel: document.querySelector("#crop-x-label"),
  cropY: document.querySelector("#crop-y"),
  cropYLabel: document.querySelector("#crop-y-label"),
  cropReset: document.querySelector("#crop-reset"),
  photoCaption: document.querySelector("#photo-caption"),
  preview: document.querySelector("#preview-canvas"),
  emptyPreview: document.querySelector("#empty-preview"),
  sheetCount: document.querySelector("#sheet-count"),
  pdfButton: document.querySelector("#pdf-button"),
  shareButton: document.querySelector("#share-button"),
  pngButton: document.querySelector("#png-button"),
  status: document.querySelector("#status"),
  previewViewport: document.querySelector("#preview-viewport"),
  zoomButton: document.querySelector("#zoom-button"),
  mobileBar: document.querySelector("#mobile-bar"),
  mobilePreview: document.querySelector("#mobile-preview"),
  mobilePdf: document.querySelector("#mobile-pdf"),
};
const state = {
  photos: [],
  cropPhotoIndex: 0,
  lut: null,
  lutName: "",
  lutAmount: 100,
  selectedPreset: "",
  customLut: null,
  customLutName: "",
  presets: [],
  presetButtons: new Map(),
  previewCache: new Map(),
  previewGeneration: 0,
  presetLoadGeneration: 0,
  exifr: null,
  dependencyPromises: new Map(),
  busy: false,
};

function setStatus(message, kind = "info") {
  elements.status.textContent = message;
  elements.status.dataset.kind = kind;
}

function loadScript(key, url, globalName) {
  if (window[globalName]) return Promise.resolve(window[globalName]);
  if (state.dependencyPromises.has(key)) return state.dependencyPromises.get(key);

  const promise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = url;
    script.async = true;
    script.onload = () => {
      if (window[globalName]) resolve(window[globalName]);
      else reject(new Error(`${key} loaded without exposing its expected API.`));
    };
    script.onerror = () => reject(new Error(`Could not load ${key} from ${url}. Check your internet connection and try again.`));
    document.head.append(script);
  });
  state.dependencyPromises.set(key, promise);
  promise.catch(() => {
    if (state.dependencyPromises.get(key) === promise) state.dependencyPromises.delete(key);
  });
  return promise;
}

async function loadExifLibrary() {
  if (state.exifr) return state.exifr;
  state.exifr = await loadScript(
    "EXIF reader",
    "https://cdn.jsdelivr.net/npm/exifr@7.1.3/dist/lite.umd.js",
    "exifr",
  );
  return state.exifr;
}

function loadPdfLibrary() {
  return loadScript(
    "PDF exporter",
    "https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js",
    "jspdf",
  );
}

function formatExposure(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "";
  if (value >= 1) return `${value}s`;
  return `1/${Math.round(1 / value)}s`;
}

function formatDate(value) {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric" }).format(date);
}

function metadataCaption(photo) {
  const selected = new Set(elements.metadata.filter((input) => input.checked).map((input) => input.value));
  const meta = photo.metadata || {};
  const parts = photo.caption.trim() ? [photo.caption.trim()] : [];
  const takenAt = meta.DateTimeOriginal || meta.CreateDate || meta.DateTime;
  if (selected.has("date") && takenAt) parts.push(formatDate(takenAt));
  if (selected.has("camera")) {
    const camera = [meta.Make, meta.Model].filter(Boolean).join(" ").replace(/^(\S+)\s+\1\b/, "$1");
    if (camera) parts.push(camera);
  }
  if (selected.has("lens") && meta.LensModel) parts.push(meta.LensModel);
  if (selected.has("exposure")) {
    const exposure = [
      Number.isFinite(meta.FNumber) ? `f/${meta.FNumber}` : "",
      formatExposure(meta.ExposureTime),
      Number.isFinite(meta.ISO) ? `ISO ${meta.ISO}` : "",
    ].filter(Boolean).join(" ");
    if (exposure) parts.push(exposure);
  }
  return parts.join(" · ");
}

function renderCaptionStylePreview() {
  const photo = state.photos[state.cropPhotoIndex];
  const caption = photo ? metadataCaption(photo) : "";
  const fontFamily = CAPTION_FONTS[elements.captionFont.value] || CAPTION_FONTS.serif;
  elements.captionStylePreview.dataset.placement = elements.captionPlacement.value;
  elements.captionStylePreviewText.textContent = caption || "Sample caption";
  elements.captionStylePreviewText.style.fontFamily = fontFamily;
  elements.captionStylePreviewText.style.color = elements.captionColor.value;
}

async function extractMetadata(file) {
  let exifr;
  try {
    exifr = await loadExifLibrary();
  } catch (error) {
    throw new Error(`EXIF data for ${file.name} could not be read: ${error.message}`);
  }
  try {
    return await exifr.parse(file, {
      pick: ["DateTimeOriginal", "CreateDate", "DateTime", "Make", "Model", "LensModel", "FNumber", "ExposureTime", "ISO"],
    }) || {};
  } catch (error) {
    // Photos without EXIF (screenshots, PNGs, edited exports) are normal, not an error.
    console.warn(`No EXIF data for ${file.name}:`, error);
    return {};
  }
}

function imageFromFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => resolve({ image, url });
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`Could not open "${file.name}". This browser may not support its image format. On Mac, try Safari or export the photo as JPEG.`));
    };
    image.src = url;
  });
}

async function selectPhotos(files) {
  const imageExtension = /\.(avif|bmp|gif|heic|heif|jpe?g|png|tiff?|webp)$/i;
  const accepted = [...files].filter((file) => file.type.startsWith("image/") || imageExtension.test(file.name));
  if (!accepted.length) {
    setStatus("Choose an image file such as JPG, PNG, HEIC, TIFF, or WebP.", "error");
    return;
  }
  clearPhotos();
  setStatus(`Loading ${accepted.length} ${accepted.length === 1 ? "photo" : "photos"}…`);
  const metadataErrors = [];
  const imageResults = await Promise.allSettled(accepted.map(imageFromFile));
  for (let index = 0; index < accepted.length; index += 1) {
    const result = imageResults[index];
    if (result.status === "rejected") {
      metadataErrors.push(result.reason.message);
      continue;
    }
    let metadata = {};
    try {
      metadata = await extractMetadata(accepted[index]);
    } catch (error) {
      metadataErrors.push(error.message);
    }
    state.photos.push({
      file: accepted[index],
      image: result.value.image,
      url: result.value.url,
      metadata,
      cropX: 0.5,
      cropY: 0.5,
      caption: "",
    });
  }
  if (state.photos.length === 0) {
    setStatus(metadataErrors.join(" "), "error");
  } else {
    renderPhotoList();
    renderCropControls();
    renderPreview();
    renderPresetCards();
    void refreshPresetPreviews();
    const detail = metadataErrors.length
      ? ` Some details could not be read: ${metadataErrors.join(" ")}`
      : "";
    setStatus(`${state.photos.length} ${state.photos.length === 1 ? "photo is" : "photos are"} ready.${detail}`, metadataErrors.length ? "warning" : "info");
  }
}

function clearPhotos() {
  state.previewGeneration += 1;
  state.previewCache.clear();
  for (const photo of state.photos) URL.revokeObjectURL(photo.url);
  state.photos = [];
  state.cropPhotoIndex = 0;
  elements.photoList.replaceChildren();
  renderCropControls();
  elements.preview.getContext("2d").clearRect(0, 0, elements.preview.width, elements.preview.height);
  renderPresetCards();
}

function renderPhotoList() {
  elements.photoList.replaceChildren();
  for (const photo of state.photos) {
    const thumb = document.createElement("div");
    thumb.className = "photo-thumb";
    const image = document.createElement("img");
    image.src = photo.url;
    image.alt = "";
    image.style.objectPosition = `${photo.cropX * 100}% ${photo.cropY * 100}%`;
    const name = document.createElement("span");
    name.textContent = photo.file.name;
    thumb.append(image, name);
    elements.photoList.append(thumb);
  }
}

function renderCropControls() {
  const hasPhotos = state.photos.length > 0;
  elements.cropPhoto.replaceChildren();
  if (hasPhotos) {
    state.photos.forEach((photo, index) => {
      const option = document.createElement("option");
      option.value = String(index);
      option.textContent = `${index + 1}. ${photo.file.name}`;
      elements.cropPhoto.append(option);
    });
    state.cropPhotoIndex = Math.min(state.cropPhotoIndex, state.photos.length - 1);
    elements.cropPhoto.value = String(state.cropPhotoIndex);
  }
  const disabled = !hasPhotos || state.busy;
  elements.cropPhoto.disabled = disabled;
  const photo = hasPhotos ? state.photos[state.cropPhotoIndex] : null;
  const targetRatio = elements.border.checked ? 1 : 3.5 / 4.25;
  const sourceRatio = photo ? photo.image.naturalWidth / photo.image.naturalHeight : targetRatio;
  elements.cropX.disabled = disabled || sourceRatio <= targetRatio;
  elements.cropY.disabled = disabled || sourceRatio >= targetRatio;
  elements.cropReset.disabled = disabled;
  elements.photoCaption.disabled = disabled;
  if (!hasPhotos) {
    elements.cropX.value = "50";
    elements.cropY.value = "50";
    elements.cropXLabel.textContent = "50%";
    elements.cropYLabel.textContent = "50%";
    elements.photoCaption.value = "";
    return;
  }
  elements.cropX.value = String(Math.round(photo.cropX * 100));
  elements.cropY.value = String(Math.round(photo.cropY * 100));
  elements.cropXLabel.textContent = `${elements.cropX.value}%`;
  elements.cropYLabel.textContent = `${elements.cropY.value}%`;
  elements.photoCaption.value = photo.caption;
}

function updateSelectedPhotoCrop(axis, value) {
  const photo = state.photos[state.cropPhotoIndex];
  if (!photo) return;
  const position = Number(value) / 100;
  photo[axis === "x" ? "cropX" : "cropY"] = position;
  const label = axis === "x" ? elements.cropXLabel : elements.cropYLabel;
  label.textContent = `${value}%`;
  const thumbnail = elements.photoList.children[state.cropPhotoIndex]?.querySelector("img");
  if (thumbnail) thumbnail.style.objectPosition = `${photo.cropX * 100}% ${photo.cropY * 100}%`;
  renderPreview();
}

function geometry(count, width, height, visibleCount = count) {
  const capacityGrid = GRID[count];
  const scale = width / PAGE.width;
  const marginX = width * (0.72 / LETTER.width);
  const marginTop = height * (0.9 / LETTER.height);
  const marginBottom = height * (0.65 / LETTER.height);
  const gap = width * (0.28 / LETTER.width);
  const availableWidth = width - 2 * marginX;
  const availableHeight = height - marginTop - marginBottom;
  const cellWidth = (availableWidth - (capacityGrid.columns - 1) * gap) / capacityGrid.columns;
  const cellHeight = (availableHeight - (capacityGrid.rows - 1) * gap) / capacityGrid.rows;
  const cardRatio = 3.5 / 4.25;
  const singleWidthCap = width * (5 / LETTER.width);
  const cardWidth = count === 1
    ? Math.min(singleWidthCap, cellHeight * cardRatio)
    : Math.min(cellWidth, cellHeight * cardRatio);
  const cardHeight = cardWidth / cardRatio;
  const visibleGrid = visibleCount === 1
    ? { columns: 1 }
    : visibleCount <= 2
      ? { columns: 1 }
      : visibleCount <= 4
        ? { columns: 2 }
        : visibleCount <= 6
          ? { columns: 2 }
          : { columns: 3 };
  const visibleRows = Math.ceil(visibleCount / visibleGrid.columns);
  const blockHeight = visibleRows * cardHeight + (visibleRows - 1) * gap;
  const startY = (height - blockHeight) / 2;
  const positions = [];
  let placed = 0;
  for (let row = 0; row < visibleRows; row += 1) {
    const cardsInRow = Math.min(visibleGrid.columns, visibleCount - placed);
    const rowWidth = cardsInRow * cardWidth + (cardsInRow - 1) * gap;
    const startX = (width - rowWidth) / 2;
    for (let column = 0; column < cardsInRow; column += 1) {
      positions.push({
        x: startX + column * (cardWidth + gap),
        y: startY + row * (cardHeight + gap),
        width: cardWidth,
        height: cardHeight,
      });
    }
    placed += cardsInRow;
  }
  return { positions, scale };
}

function drawCroppedImage(context, image, x, y, width, height, crop = { x: 0.5, y: 0.5 }) {
  const sourceRatio = image.naturalWidth / image.naturalHeight;
  const targetRatio = width / height;
  // Callers pass either a photo ({ cropX, cropY }) or a plain { x, y } position.
  const cropX = Math.max(0, Math.min(1, Number(crop.cropX ?? crop.x ?? 0.5) || 0));
  const cropY = Math.max(0, Math.min(1, Number(crop.cropY ?? crop.y ?? 0.5) || 0));
  let sourceX = 0;
  let sourceY = 0;
  let sourceWidth = image.naturalWidth;
  let sourceHeight = image.naturalHeight;
  if (sourceRatio > targetRatio) {
    sourceWidth = image.naturalHeight * targetRatio;
    sourceX = (image.naturalWidth - sourceWidth) * cropX;
  } else {
    sourceHeight = image.naturalWidth / targetRatio;
    sourceY = (image.naturalHeight - sourceHeight) * cropY;
  }
  context.drawImage(image, sourceX, sourceY, sourceWidth, sourceHeight, x, y, width, height);
}

function applyLut(context, x, y, width, height, lut, amount = 1) {
  const imageData = context.getImageData(x, y, width, height);
  const pixels = imageData.data;
  const strength = Math.max(0, Math.min(1, amount));
  const max = lut.size - 1;
  for (let index = 0; index < pixels.length; index += 4) {
    const originalRed = pixels[index];
    const originalGreen = pixels[index + 1];
    const originalBlue = pixels[index + 2];
    const red = Math.max(0, Math.min(1, (originalRed / 255 - lut.domainMin[0]) / (lut.domainMax[0] - lut.domainMin[0]))) * max;
    const green = Math.max(0, Math.min(1, (originalGreen / 255 - lut.domainMin[1]) / (lut.domainMax[1] - lut.domainMin[1]))) * max;
    const blue = Math.max(0, Math.min(1, (originalBlue / 255 - lut.domainMin[2]) / (lut.domainMax[2] - lut.domainMin[2]))) * max;
    const r0 = Math.floor(red);
    const g0 = Math.floor(green);
    const b0 = Math.floor(blue);
    const r1 = Math.min(max, r0 + 1);
    const g1 = Math.min(max, g0 + 1);
    const b1 = Math.min(max, b0 + 1);
    const fr = red - r0;
    const fg = green - g0;
    const fb = blue - b0;
    for (let channel = 0; channel < 3; channel += 1) {
      const sample = (r, g, b) => lut.values[((b * lut.size + g) * lut.size + r) * 3 + channel];
      const c00 = sample(r0, g0, b0) * (1 - fr) + sample(r1, g0, b0) * fr;
      const c10 = sample(r0, g1, b0) * (1 - fr) + sample(r1, g1, b0) * fr;
      const c01 = sample(r0, g0, b1) * (1 - fr) + sample(r1, g0, b1) * fr;
      const c11 = sample(r0, g1, b1) * (1 - fr) + sample(r1, g1, b1) * fr;
      const c0 = c00 * (1 - fg) + c10 * fg;
      const c1 = c01 * (1 - fg) + c11 * fg;
      const transformed = Math.max(0, Math.min(1, c0 * (1 - fb) + c1 * fb)) * 255;
      const original = channel === 0 ? originalRed : channel === 1 ? originalGreen : originalBlue;
      pixels[index + channel] = Math.round(original * (1 - strength) + transformed * strength);
    }
  }
  context.putImageData(imageData, x, y);
}

function drawCropMarks(context, card, scale) {
  const offset = LETTER.dpi * 0.045 * scale;
  const length = LETTER.dpi * 0.09 * scale;
  const lineWidth = Math.max(1, LETTER.dpi * 0.006 * scale);
  context.save();
  context.strokeStyle = "#24231f";
  context.lineWidth = lineWidth;
  context.lineCap = "butt";
  const right = card.x + card.width;
  const bottom = card.y + card.height;
  context.beginPath();
  for (const x of [card.x, right]) {
    const direction = x === card.x ? -1 : 1;
    for (const y of [card.y, bottom]) {
      const verticalDirection = y === card.y ? -1 : 1;
      context.moveTo(x + direction * offset, y + verticalDirection * offset);
      context.lineTo(x + direction * (offset + length), y + verticalDirection * offset);
      context.moveTo(x + direction * offset, y + verticalDirection * offset);
      context.lineTo(x + direction * offset, y + verticalDirection * (offset + length));
    }
  }
  context.stroke();
  context.restore();
}

function wrapCaption(context, caption, maxWidth) {
  // Prefer breaking between caption parts (" · "), then between words.
  const fits = (text) => context.measureText(text).width <= maxWidth;
  const lines = [];
  let current = "";
  const push = (text, separator) => {
    const candidate = current ? `${current}${separator}${text}` : text;
    if (fits(candidate)) current = candidate;
    else {
      if (current) lines.push(current);
      current = text;
    }
  };
  for (const part of caption.split(" · ")) {
    if (fits(part)) {
      push(part, " · ");
      continue;
    }
    if (current) lines.push(current);
    current = "";
    for (const word of part.split(/\s+/)) push(word, " ");
    lines.push(current);
    current = "";
  }
  if (current) lines.push(current);
  return lines;
}

function drawCard(context, photo, card, scale) {
  const withBorder = elements.border.checked;
  const imageX = Math.round(withBorder ? card.x + card.width * (0.2 / 3.5) : card.x);
  const imageY = Math.round(withBorder ? card.y + card.height * (0.2 / 4.25) : card.y);
  const imageWidth = Math.round(withBorder ? card.width * (3.1 / 3.5) : card.width);
  const imageHeight = Math.round(withBorder ? card.height * (3.1 / 4.25) : card.height);
  context.save();
  context.fillStyle = "#fff";
  context.fillRect(card.x, card.y, card.width, card.height);
  if (state.lut) {
    context.filter = "none";
    drawCroppedImage(context, photo.image, imageX, imageY, imageWidth, imageHeight, photo);
    applyLut(context, imageX, imageY, imageWidth, imageHeight, state.lut, state.lutAmount / 100);
  } else {
    context.filter = "none";
    drawCroppedImage(context, photo.image, imageX, imageY, imageWidth, imageHeight, photo);
  }
  const caption = metadataCaption(photo);
  const placement = elements.captionPlacement.value;
  if (caption && (placement !== "border" || withBorder)) {
    const overImage = placement !== "border";
    context.fillStyle = elements.captionColor.value;
    context.textAlign = "center";
    context.textBaseline = "middle";
    const maxWidth = (overImage ? imageWidth : card.width) * (overImage ? 0.86 : 0.88);
    const maxLines = overImage ? 2 : 3;
    const fontFamily = CAPTION_FONTS[elements.captionFont.value] || CAPTION_FONTS.serif;
    let fontSize = Math.max(11 * scale, card.width * 0.042);
    const minSize = Math.max(8 * scale, card.width * 0.03);
    let lines;
    for (;;) {
      context.font = `500 ${fontSize}px ${fontFamily}`;
      lines = wrapCaption(context, caption, maxWidth);
      if (lines.length <= maxLines || fontSize <= minSize) break;
      fontSize = Math.max(minSize, fontSize - scale);
    }
    if (lines.length > maxLines) {
      lines = lines.slice(0, maxLines);
      let last = lines[maxLines - 1];
      while (context.measureText(`${last}…`).width > maxWidth && last.length > 1) last = last.slice(0, -1);
      lines[maxLines - 1] = `${last}…`;
    }
    const lineHeight = fontSize * 1.28;
    const blockHeight = lineHeight * lines.length;
    const blockCenter = placement === "border"
      ? card.y + card.height * (3.77 / 4.25)
      : placement === "image-top"
        ? imageY + imageHeight * 0.05 + blockHeight / 2
        : imageY + imageHeight * 0.95 - blockHeight / 2;
    if (overImage) {
      const color = elements.captionColor.value.match(/^#([0-9a-f]{6})$/i);
      if (color) {
        const hex = color[1];
        const brightness = (Number.parseInt(hex.slice(0, 2), 16) * 299
          + Number.parseInt(hex.slice(2, 4), 16) * 587
          + Number.parseInt(hex.slice(4, 6), 16) * 114) / 1000;
        context.shadowColor = brightness > 145 ? "rgba(0, 0, 0, .8)" : "rgba(255, 255, 255, .9)";
        context.shadowBlur = Math.max(1, scale * 5);
      }
    }
    lines.forEach((line, index) => {
      const y = blockCenter - blockHeight / 2 + lineHeight * (index + 0.5);
      context.fillText(line, card.x + card.width / 2, y, maxWidth);
    });
  }
  context.restore();
  drawCropMarks(context, card, scale);
}

function renderPage(pageIndex, width = PAGE.width, height = PAGE.height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: Boolean(state.lut) });
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.fillStyle = "#fff";
  context.fillRect(0, 0, width, height);
  const count = Number(elements.count.value);
  const firstPhoto = pageIndex * count;
  const pagePhotos = state.photos.slice(firstPhoto, firstPhoto + count);
  const { positions, scale } = geometry(count, width, height, pagePhotos.length);
  const topLabelSize = Math.round(LETTER.dpi * 0.16 * scale);
  context.fillStyle = "#34312d";
  context.font = `600 ${topLabelSize}px system-ui, sans-serif`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText("TOP ↑", width / 2, height * (0.34 / LETTER.height));
  pagePhotos.forEach((photo, index) => drawCard(context, photo, positions[index], scale));
  return canvas;
}

function renderPreview() {
  renderCaptionStylePreview();
  const hasPhotos = state.photos.length > 0;
  elements.lutAmount.value = String(state.lutAmount);
  elements.lutAmountLabel.textContent = `${state.lutAmount}%`;
  elements.lutAmount.disabled = !state.lut || state.busy;
  elements.photoCount.textContent = hasPhotos
    ? `${state.photos.length} ${state.photos.length === 1 ? "photo" : "photos"} selected`
    : "No photos yet";
  elements.emptyPreview.hidden = hasPhotos;
  elements.photoList.hidden = !hasPhotos;
  elements.pdfButton.disabled = !hasPhotos || state.busy;
  elements.shareButton.disabled = !hasPhotos || state.busy;
  elements.pngButton.disabled = !hasPhotos || state.busy;
  elements.zoomButton.hidden = !hasPhotos;
  elements.mobileBar.hidden = !hasPhotos;
  elements.mobilePdf.disabled = !hasPhotos || state.busy;
  if (!hasPhotos) {
    elements.sheetCount.textContent = "Add photos to begin";
    return;
  }
  const count = Number(elements.count.value);
  const pages = Math.ceil(state.photos.length / count);
  elements.sheetCount.textContent = `${pages} ${pages === 1 ? "sheet" : "sheets"} · ${count} per sheet`;
  try {
    const previewPage = renderPage(0, elements.preview.width, elements.preview.height);
    const context = elements.preview.getContext("2d");
    context.clearRect(0, 0, elements.preview.width, elements.preview.height);
    context.drawImage(previewPage, 0, 0);
  } catch (error) {
    setStatus(`Preview could not be rendered: ${error.message}`, "error");
  }
}

function parseCube(source, filename) {
  let size = 0;
  let domainMin = [0, 0, 0];
  let domainMax = [1, 1, 1];
  const values = [];
  for (const line of source.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const parts = trimmed.split(/\s+/);
    if (parts[0] === "TITLE") continue;
    if (parts[0] === "DOMAIN_MIN" || parts[0] === "DOMAIN_MAX") {
      const domain = parts.slice(1).map(Number);
      if (domain.length !== 3 || domain.some((value) => !Number.isFinite(value))) {
        throw new Error(`${filename} has an invalid ${parts[0]} declaration.`);
      }
      if (parts[0] === "DOMAIN_MIN") domainMin = domain;
      else domainMax = domain;
      continue;
    }
    if (parts[0] === "LUT_3D_SIZE") {
      size = Number(parts[1]);
      if (!Number.isInteger(size) || size < 2 || size > 64) {
        throw new Error(`${filename} has an unsupported LUT_3D_SIZE. Use a value from 2 to 64.`);
      }
      continue;
    }
    if (parts[0] === "LUT_1D_SIZE") {
      throw new Error(`${filename} is a 1D LUT; this app requires a 3D .cube LUT.`);
    }
    if (parts.length === 3 && parts.every((part) => Number.isFinite(Number(part)))) {
      values.push(Number(parts[0]), Number(parts[1]), Number(parts[2]));
    }
  }
  if (!size) throw new Error(`${filename} does not declare LUT_3D_SIZE.`);
  if (values.length !== size ** 3 * 3) {
    throw new Error(`${filename} contains ${values.length / 3} color entries; ${size ** 3} are required for its ${size}³ LUT.`);
  }
  if (domainMin.some((value, index) => value >= domainMax[index])) {
    throw new Error(`${filename} must have DOMAIN_MIN values below DOMAIN_MAX.`);
  }
  return { size, values, domainMin, domainMax };
}

async function loadPresetManifest() {
  try {
    const response = await fetch("presets/manifest.json", { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const entries = await response.json();
    if (!Array.isArray(entries)) throw new Error("manifest.json must contain a JSON array.");
    for (const entry of entries) {
      const item = typeof entry === "string" ? { title: entry, file: entry } : entry;
      if (!item || typeof item.file !== "string" || typeof item.title !== "string") {
        throw new Error("Each manifest item must be a filename or an object with title and file strings.");
      }
      state.presets.push({ title: item.title, file: item.file });
    }
  } catch (error) {
    setStatus(`Included LUT presets could not be loaded: ${error.message}`, "warning");
  }
  renderPresetCards();
  void refreshPresetPreviews();
}

function presetButtonKey(filename) {
  return filename || "";
}

function renderPresetCards() {
  elements.presetGrid.replaceChildren();
  state.presetButtons.clear();
  const entries = [
    { title: "Original", file: "", isOriginal: true },
    ...state.presets,
  ];
  if (state.customLut) entries.push({ title: `Custom: ${state.customLutName}`, file: "__custom__" });

  for (const preset of entries) {
    const button = document.createElement("button");
    button.className = "preset-card";
    button.type = "button";
    button.dataset.presetFile = preset.file;
    button.setAttribute("aria-pressed", String(state.selectedPreset === preset.file));
    button.setAttribute("aria-label", `${preset.title}${preset.file ? " film simulation" : ", no film simulation"}`);
    button.disabled = state.busy;

    const canvas = document.createElement("canvas");
    canvas.width = 144;
    canvas.height = 108;
    canvas.setAttribute("aria-hidden", "true");
    const status = document.createElement("span");
    status.className = "preset-card-status";
    const title = document.createElement("span");
    title.className = "preset-card-title";
    title.textContent = preset.title;
    button.append(canvas, title, status);
    button.addEventListener("click", () => selectPreset(preset.file));
    elements.presetGrid.append(button);
    state.presetButtons.set(presetButtonKey(preset.file), button);

    if (!state.photos.length) {
      status.textContent = "Choose a photo";
      const context = canvas.getContext("2d");
      context.fillStyle = "#eee8dd";
      context.fillRect(0, 0, canvas.width, canvas.height);
    } else if (preset.isOriginal) {
      status.textContent = "No LUT";
      drawCroppedImage(canvas.getContext("2d"), state.photos[0].image, 0, 0, canvas.width, canvas.height, state.photos[0]);
    } else {
      status.textContent = "Preparing preview…";
    }

    const cached = state.photos.length && !preset.isOriginal
      ? state.previewCache.get(`${state.photos[0].url}|${preset.file}`)
      : null;
    if (cached) drawCachedPresetPreview(button, cached, state.previewGeneration);
  }
}

function drawCachedPresetPreview(button, dataUrl, generation) {
  const image = new Image();
  image.onload = () => {
    if (generation !== state.previewGeneration || !button.isConnected) return;
    const canvas = button.querySelector("canvas");
    canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
    button.querySelector(".preset-card-status").textContent = "Preview ready";
  };
  image.src = dataUrl;
}

async function refreshPresetPreviews() {
  const generation = ++state.previewGeneration;
  const photo = state.photos[0];
  if (!photo) return;

  for (const preset of state.presets) {
    if (generation !== state.previewGeneration) return;
    const button = state.presetButtons.get(presetButtonKey(preset.file));
    if (!button) continue;
    const cacheKey = `${photo.url}|${preset.file}`;
    const cached = state.previewCache.get(cacheKey);
    if (cached) {
      drawCachedPresetPreview(button, cached, generation);
      continue;
    }
    try {
      const response = await fetch(`presets/${encodeURIComponent(preset.file)}`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const lut = parseCube(await response.text(), preset.file);
      if (generation !== state.previewGeneration) return;
      const canvas = button.querySelector("canvas");
      const context = canvas.getContext("2d", { willReadFrequently: true });
      drawCroppedImage(context, photo.image, 0, 0, canvas.width, canvas.height, photo);
      applyLut(context, 0, 0, canvas.width, canvas.height, lut);
      state.previewCache.set(cacheKey, canvas.toDataURL("image/jpeg", .82));
      button.querySelector(".preset-card-status").textContent = "Preview ready";
    } catch (error) {
      if (generation !== state.previewGeneration) return;
      button.querySelector(".preset-card-status").textContent = "Preview unavailable";
      button.title = `Could not preview ${preset.title}: ${error.message}`;
    }
  }

  if (state.customLut && generation === state.previewGeneration) {
    const button = state.presetButtons.get("__custom__");
    if (button) {
      const canvas = button.querySelector("canvas");
      const context = canvas.getContext("2d", { willReadFrequently: true });
      drawCroppedImage(context, photo.image, 0, 0, canvas.width, canvas.height, photo);
      applyLut(context, 0, 0, canvas.width, canvas.height, state.customLut);
      button.querySelector(".preset-card-status").textContent = "Preview ready";
    }
  }
}

async function selectLutFile(file) {
  if (!file) return;
  try {
    state.customLut = parseCube(await file.text(), file.name);
    state.customLutName = file.name;
    state.selectedPreset = "__custom__";
    state.lut = state.customLut;
    state.lutName = file.name;
    renderPreview();
    renderPresetCards();
    void refreshPresetPreviews();
    setStatus(`Applied ${file.name}.`);
  } catch (error) {
    state.customLut = null;
    state.customLutName = "";
    state.selectedPreset = "";
    state.lut = null;
    state.lutName = "";
    renderPreview();
    renderPresetCards();
    setStatus(error.message, "error");
  }
}

async function selectPreset(filename) {
  const generation = ++state.presetLoadGeneration;
  state.selectedPreset = filename;
  for (const [key, button] of state.presetButtons) {
    button.setAttribute("aria-pressed", String(key === filename));
  }
  if (filename === "__custom__") {
    state.lut = state.customLut;
    state.lutName = state.customLutName;
    renderPreview();
    setStatus(`Applied ${state.customLutName}.`);
    return;
  }
  if (!filename) {
    state.lut = null;
    state.lutName = "";
    renderPreview();
    setStatus("Showing the original photo with no film LUT.");
    return;
  }
  try {
    if (state.lut && state.lutName === filename) return;
    state.lut = null;
    state.lutName = "";
    renderPreview();
    setStatus("Loading film simulation…");
    const response = await fetch(`presets/${encodeURIComponent(filename)}`);
    if (!response.ok) throw new Error(`Could not load ${filename} (HTTP ${response.status}).`);
    const lut = parseCube(await response.text(), filename);
    if (generation !== state.presetLoadGeneration) return;
    state.lut = lut;
    state.lutName = filename;
    renderPreview();
    const preset = state.presets.find((entry) => entry.file === filename);
    setStatus(`Applied ${preset ? preset.title : filename}.`);
  } catch (error) {
    if (generation !== state.presetLoadGeneration) return;
    state.selectedPreset = "";
    state.lut = null;
    state.lutName = "";
    for (const [key, button] of state.presetButtons) {
      button.setAttribute("aria-pressed", String(key === ""));
    }
    renderPreview();
    setStatus(error.message, "error");
  }
}

function setBusy(busy) {
  state.busy = busy;
  renderCropControls();
  renderPreview();
  elements.count.disabled = busy;
  elements.lutAmount.disabled = !state.lut || busy;
  elements.border.disabled = busy;
  elements.lutInput.disabled = busy;
  elements.captionFont.disabled = busy;
  elements.captionPlacement.disabled = busy;
  elements.captionColor.disabled = busy;
  for (const button of state.presetButtons.values()) button.disabled = busy;
}

function canvasToBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("The browser could not encode this print sheet as a PNG."));
    }, "image/png");
  });
}

function crc32(bytes) {
  let crc = -1;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ -1) >>> 0;
}

function write16(view, offset, value) {
  view.setUint16(offset, value, true);
}

function write32(view, offset, value) {
  view.setUint32(offset, value, true);
}

function zipStored(files) {
  const encoder = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const file of files) {
    const filename = encoder.encode(file.name);
    const data = file.bytes;
    const checksum = crc32(data);
    const localHeader = new Uint8Array(30 + filename.length);
    const localView = new DataView(localHeader.buffer);
    write32(localView, 0, 0x04034b50);
    write16(localView, 4, 20);
    write32(localView, 14, checksum);
    write32(localView, 18, data.length);
    write32(localView, 22, data.length);
    write16(localView, 26, filename.length);
    localHeader.set(filename, 30);
    localParts.push(localHeader, data);

    const centralHeader = new Uint8Array(46 + filename.length);
    const centralView = new DataView(centralHeader.buffer);
    write32(centralView, 0, 0x02014b50);
    write16(centralView, 4, 20);
    write16(centralView, 6, 20);
    write32(centralView, 16, checksum);
    write32(centralView, 20, data.length);
    write32(centralView, 24, data.length);
    write16(centralView, 28, filename.length);
    write32(centralView, 42, offset);
    centralHeader.set(filename, 46);
    centralParts.push(centralHeader);
    offset += localHeader.length + data.length;
  }
  const centralSize = centralParts.reduce((total, part) => total + part.length, 0);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  write32(endView, 0, 0x06054b50);
  write16(endView, 8, files.length);
  write16(endView, 10, files.length);
  write32(endView, 12, centralSize);
  write32(endView, 16, offset);
  return new Blob([...localParts, ...centralParts, end], { type: "application/zip" });
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function outputBaseName() {
  return state.photos.length === 1
    ? state.photos[0].file.name.replace(/\.[^.]+$/, "")
    : "polaroid-prints";
}

async function renderAllPages(onPage) {
  const count = Number(elements.count.value);
  const total = Math.ceil(state.photos.length / count);
  for (let pageIndex = 0; pageIndex < total; pageIndex += 1) {
    setStatus(`Rendering sheet ${pageIndex + 1} of ${total} at ${LETTER.dpi} DPI…`);
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await onPage(renderPage(pageIndex));
  }
}

async function buildPdf() {
  setBusy(true);
  try {
    setStatus("Loading the PDF exporter…");
    const jspdf = await loadPdfLibrary();
    const Pdf = jspdf.jsPDF;
    if (typeof Pdf !== "function") throw new Error("The PDF library did not expose a jsPDF constructor.");
    const pdf = new Pdf({ orientation: "portrait", unit: "pt", format: "letter", compress: true });
    let pageIndex = 0;
    await renderAllPages(async (canvas) => {
      if (pageIndex > 0) pdf.addPage("letter", "portrait");
      pdf.addImage(canvas, "PNG", 0, 0, 612, 792, undefined, "FAST");
      pageIndex += 1;
    });
    return pdf;
  } finally {
    setBusy(false);
  }
}

async function exportPdf(share) {
  try {
    const pdf = await buildPdf();
    const filename = `${outputBaseName()}-letter-print.pdf`;
    if (share && navigator.share) {
      const blob = pdf.output("blob");
      const file = new File([blob], filename, { type: "application/pdf" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: "Polaroid Print Studio", text: "Letter-size photo prints" });
          setStatus("PDF shared. Choose HP Smart to send it to your printer.");
          return;
        } catch (error) {
          if (error.name === "AbortError") {
            setStatus("Sharing was cancelled; your PDF was not sent.", "warning");
            return;
          }
          throw new Error(`The share sheet failed: ${error.message}`);
        }
      }
    }
    pdf.save(filename);
    setStatus(`Saved ${filename}. Print it at 100% / Actual Size.`);
  } catch (error) {
    setStatus(`PDF export failed: ${error.message}`, "error");
  }
}

async function exportPngs() {
  setBusy(true);
  try {
    const files = [];
    let pageIndex = 0;
    await renderAllPages(async (canvas) => {
      const blob = await canvasToBlob(canvas);
      files.push({
        name: `sheet-${String(pageIndex + 1).padStart(2, "0")}.png`,
        bytes: new Uint8Array(await blob.arrayBuffer()),
      });
      pageIndex += 1;
    });
    const archive = zipStored(files);
    downloadBlob(archive, `${outputBaseName()}-letter-sheets.zip`);
    setStatus(`Saved ${files.length} 300-DPI PNG ${files.length === 1 ? "sheet" : "sheets"} in a ZIP archive.`);
  } catch (error) {
    setStatus(`PNG export failed: ${error.message}`, "error");
  } finally {
    setBusy(false);
  }
}

elements.choosePhotos.addEventListener("click", () => {
  try {
    if (typeof elements.photoInput.showPicker === "function") elements.photoInput.showPicker();
    else elements.photoInput.click();
  } catch (error) {
    setStatus(`Could not open the photo picker: ${error.message}`, "error");
  }
});
elements.photoInput.addEventListener("change", (event) => {
  selectPhotos(event.target.files);
  event.target.value = "";
});
elements.count.addEventListener("change", renderPreview);
elements.lutAmount.addEventListener("input", () => {
  state.lutAmount = Number(elements.lutAmount.value);
  elements.lutAmountLabel.textContent = `${state.lutAmount}%`;
  renderPreview();
});
elements.border.addEventListener("change", () => {
  renderCropControls();
  renderPreview();
});
elements.metadata.forEach((input) => input.addEventListener("change", renderPreview));
elements.captionFont.addEventListener("change", renderPreview);
elements.captionPlacement.addEventListener("change", renderPreview);
elements.captionColor.addEventListener("input", renderPreview);
elements.cropPhoto.addEventListener("change", () => {
  state.cropPhotoIndex = Number(elements.cropPhoto.value);
  renderCropControls();
});
elements.cropX.addEventListener("input", () => updateSelectedPhotoCrop("x", elements.cropX.value));
elements.cropY.addEventListener("input", () => updateSelectedPhotoCrop("y", elements.cropY.value));
elements.cropReset.addEventListener("click", () => {
  const photo = state.photos[state.cropPhotoIndex];
  if (!photo) return;
  photo.cropX = 0.5;
  photo.cropY = 0.5;
  renderCropControls();
  renderPreview();
});
elements.photoCaption.addEventListener("input", () => {
  const photo = state.photos[state.cropPhotoIndex];
  if (!photo) return;
  photo.caption = elements.photoCaption.value;
  renderPreview();
});
elements.lutInput.addEventListener("change", (event) => selectLutFile(event.target.files[0]));
elements.pdfButton.addEventListener("click", () => exportPdf(false));
elements.shareButton.addEventListener("click", () => exportPdf(true));
elements.pngButton.addEventListener("click", exportPngs);
elements.zoomButton.addEventListener("click", () => {
  const zoomed = elements.previewViewport.classList.toggle("zoomed");
  elements.zoomButton.setAttribute("aria-pressed", String(zoomed));
  elements.zoomButton.textContent = zoomed ? "Zoom out" : "Zoom in to read captions";
});
elements.mobilePreview.addEventListener("click", () => {
  elements.previewViewport.scrollIntoView({ behavior: "smooth", block: "start" });
});
elements.mobilePdf.addEventListener("click", () => exportPdf(false));

renderCropControls();
loadPresetManifest();

if ("serviceWorker" in navigator && location.protocol !== "file:") {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  });
}
