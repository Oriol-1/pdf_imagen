import * as pdfjsLib from "pdfjs-dist";
import JSZip from "jszip";
import { inject } from "@vercel/analytics";
import "./style.css";

inject();

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

const elements = {
  dropzone: document.querySelector("#dropzone"),
  fileInput: document.querySelector("#file-input"),
  browseButton: document.querySelector("#browse-button"),
  editor: document.querySelector("#editor"),
  fileName: document.querySelector("#file-name"),
  fileMeta: document.querySelector("#file-meta"),
  changeFile: document.querySelector("#change-file"),
  closeFile: document.querySelector("#close-file"),
  pagesGrid: document.querySelector("#pages-grid"),
  selectionCount: document.querySelector("#selection-count"),
  exportSummary: document.querySelector("#export-summary"),
  pageRange: document.querySelector("#page-range"),
  rangeHelp: document.querySelector("#range-help"),
  applyRange: document.querySelector("#apply-range"),
  qualitySelect: document.querySelector("#quality-select"),
  exportSeparate: document.querySelector("#export-separate"),
  exportJoined: document.querySelector("#export-joined"),
  status: document.querySelector("#status"),
  selectAll: document.querySelector("#select-all"),
  selectOdd: document.querySelector("#select-odd"),
  selectEven: document.querySelector("#select-even"),
  selectNone: document.querySelector("#select-none"),
};

let pdfDocument = null;
let currentFile = null;
let selectedPages = new Set();
let loadId = 0;
let busy = false;

elements.browseButton.addEventListener("click", (event) => {
  event.stopPropagation();
  elements.fileInput.click();
});
elements.dropzone.addEventListener("click", (event) => {
  if (event.target !== elements.fileInput && event.target !== elements.browseButton) {
    elements.fileInput.click();
  }
});
elements.fileInput.addEventListener("change", () => {
  if (elements.fileInput.files[0]) loadPdf(elements.fileInput.files[0]);
});
elements.changeFile.addEventListener("click", () => elements.fileInput.click());
elements.closeFile.addEventListener("click", closePdf);

for (const eventName of ["dragenter", "dragover"]) {
  elements.dropzone.addEventListener(eventName, (event) => {
    event.preventDefault();
    elements.dropzone.classList.add("dragging");
  });
}
for (const eventName of ["dragleave", "drop"]) {
  elements.dropzone.addEventListener(eventName, (event) => {
    event.preventDefault();
    elements.dropzone.classList.remove("dragging");
  });
}
elements.dropzone.addEventListener("drop", (event) => {
  const file = event.dataTransfer.files[0];
  if (file) loadPdf(file);
});

elements.selectAll.addEventListener("click", () => selectBy(() => true));
elements.selectOdd.addEventListener("click", () => selectBy((page) => page % 2 === 1));
elements.selectEven.addEventListener("click", () => selectBy((page) => page % 2 === 0));
elements.selectNone.addEventListener("click", () => selectBy(() => false));
elements.applyRange.addEventListener("click", applyPageRange);
elements.pageRange.addEventListener("keydown", (event) => {
  if (event.key === "Enter") applyPageRange();
});
elements.exportJoined.addEventListener("click", exportJoinedImage);
elements.exportSeparate.addEventListener("click", exportSeparateImages);

async function loadPdf(file) {
  if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
    setStatus("El archivo elegido no parece ser un PDF.", "error");
    return;
  }

  const thisLoad = ++loadId;
  setBusy(true, "Leyendo el documento…");
  elements.dropzone.classList.add("loading");

  try {
    const data = await file.arrayBuffer();
    const nextDocument = await pdfjsLib.getDocument({ data }).promise;
    if (thisLoad !== loadId) {
      nextDocument.destroy();
      return;
    }

    if (pdfDocument) await pdfDocument.destroy();
    pdfDocument = nextDocument;
    currentFile = file;
    selectedPages = new Set(Array.from({ length: pdfDocument.numPages }, (_, index) => index + 1));

    elements.fileName.textContent = file.name;
    elements.fileMeta.textContent = `${formatBytes(file.size)} · ${pdfDocument.numPages} ${pdfDocument.numPages === 1 ? "página" : "páginas"}`;
    elements.dropzone.hidden = true;
    elements.editor.hidden = false;
    elements.pagesGrid.innerHTML = "";
    elements.pageRange.value = "";
    clearRangeError();
    updateSelectionUI();
    setStatus("Generando vistas previas…");
    await renderThumbnails(thisLoad);
    if (thisLoad === loadId) setStatus("Documento listo.", "success");
  } catch (error) {
    console.error(error);
    setStatus(
      error?.name === "PasswordException"
        ? "Este PDF está protegido con contraseña y no se puede abrir."
        : "No se pudo abrir el PDF. Comprueba que el archivo no esté dañado.",
      "error",
    );
  } finally {
    if (thisLoad === loadId) {
      elements.dropzone.classList.remove("loading");
      setBusy(false);
    }
  }
}

async function closePdf() {
  if (busy) return;
  loadId += 1;
  const documentToClose = pdfDocument;
  pdfDocument = null;
  currentFile = null;
  selectedPages = new Set();
  elements.fileInput.value = "";
  elements.pagesGrid.innerHTML = "";
  elements.pageRange.value = "";
  elements.editor.hidden = true;
  elements.dropzone.hidden = false;
  clearRangeError();
  setStatus("");

  try {
    if (documentToClose) await documentToClose.destroy();
  } catch (error) {
    console.error("No se pudo liberar el documento PDF:", error);
  }
}

async function renderThumbnails(thisLoad) {
  for (let pageNumber = 1; pageNumber <= pdfDocument.numPages; pageNumber += 1) {
    if (thisLoad !== loadId) return;
    const page = await pdfDocument.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 0.34 });
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { alpha: false });
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);

    const card = document.createElement("button");
    card.type = "button";
    card.className = "page-card selected";
    card.dataset.page = pageNumber;
    card.setAttribute("aria-pressed", "true");
    card.setAttribute("aria-label", `Página ${pageNumber}, seleccionada`);
    card.innerHTML = `<span class="checkmark" aria-hidden="true">✓</span><span class="canvas-slot"></span><span class="page-number">PÁGINA ${String(pageNumber).padStart(2, "0")}</span>`;
    card.querySelector(".canvas-slot").append(canvas);
    card.addEventListener("click", () => togglePage(pageNumber));
    elements.pagesGrid.append(card);

    await page.render({ canvasContext: context, viewport }).promise;
    setStatus(`Generando vistas previas… ${pageNumber} de ${pdfDocument.numPages}`);
  }
}

function togglePage(pageNumber) {
  if (busy) return;
  if (selectedPages.has(pageNumber)) selectedPages.delete(pageNumber);
  else selectedPages.add(pageNumber);
  updateSelectionUI();
}

function selectBy(predicate) {
  if (!pdfDocument || busy) return;
  selectedPages = new Set(
    Array.from({ length: pdfDocument.numPages }, (_, index) => index + 1).filter(predicate),
  );
  clearRangeError();
  updateSelectionUI();
}

function applyPageRange() {
  if (!pdfDocument || busy) return;
  const value = elements.pageRange.value.trim();
  if (!value) {
    showRangeError("Escribe al menos un número de página.");
    return;
  }

  try {
    const pages = parsePageRange(value, pdfDocument.numPages);
    selectedPages = new Set(pages);
    clearRangeError();
    updateSelectionUI();
  } catch (error) {
    showRangeError(error.message);
  }
}

function parsePageRange(value, maxPage) {
  const pages = new Set();
  for (const rawPart of value.split(",")) {
    const part = rawPart.trim();
    const match = part.match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!match) throw new Error(`“${part || "…"}” no es un intervalo válido.`);
    const start = Number(match[1]);
    const end = Number(match[2] ?? match[1]);
    if (start < 1 || end < 1 || start > maxPage || end > maxPage) {
      throw new Error(`Usa números entre 1 y ${maxPage}.`);
    }
    if (start > end) throw new Error(`El intervalo “${part}” está invertido.`);
    for (let page = start; page <= end; page += 1) pages.add(page);
  }
  return [...pages].sort((a, b) => a - b);
}

function updateSelectionUI() {
  const count = selectedPages.size;
  elements.selectionCount.textContent = `${count} ${count === 1 ? "seleccionada" : "seleccionadas"}`;
  elements.exportSummary.textContent = count
    ? `${count} ${count === 1 ? "página seleccionada" : "páginas seleccionadas"}`
    : "Selecciona al menos una página";
  elements.exportJoined.disabled = !count || busy;
  elements.exportSeparate.disabled = !count || busy;

  document.querySelectorAll(".page-card").forEach((card) => {
    const page = Number(card.dataset.page);
    const selected = selectedPages.has(page);
    card.classList.toggle("selected", selected);
    card.setAttribute("aria-pressed", String(selected));
    card.setAttribute("aria-label", `Página ${page}, ${selected ? "seleccionada" : "no seleccionada"}`);
  });

  document.querySelectorAll(".chip").forEach((chip) => chip.classList.remove("active"));
  if (pdfDocument && count === pdfDocument.numPages) elements.selectAll.classList.add("active");
  else if (count === 0) elements.selectNone.classList.add("active");
}

async function renderPageToCanvas(pageNumber, scale) {
  const page = await pdfDocument.getPage(pageNumber);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const context = canvas.getContext("2d", { alpha: false });
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: context, viewport }).promise;
  return canvas;
}

async function exportJoinedImage() {
  const pages = getSelectedPages();
  if (!pages.length || busy) return;
  setBusy(true, "Preparando la imagen unida…");

  try {
    let scale = Number(elements.qualitySelect.value);
    const dimensions = [];
    for (const pageNumber of pages) {
      const page = await pdfDocument.getPage(pageNumber);
      const viewport = page.getViewport({ scale });
      dimensions.push({ width: Math.ceil(viewport.width), height: Math.ceil(viewport.height) });
    }

    const maxWidth = Math.max(...dimensions.map((item) => item.width));
    const totalHeight = dimensions.reduce((sum, item) => sum + item.height, 0);
    const maxDimension = 30000;
    const maxPixels = 120_000_000;
    const reduction = Math.min(
      1,
      maxDimension / maxWidth,
      maxDimension / totalHeight,
      Math.sqrt(maxPixels / (maxWidth * totalHeight)),
    );
    if (reduction < 1) {
      scale *= reduction;
      setStatus("Se ajustó la resolución para que la imagen completa sea compatible con el navegador.");
    }

    const rendered = [];
    for (let index = 0; index < pages.length; index += 1) {
      setStatus(`Convirtiendo página ${index + 1} de ${pages.length}…`);
      rendered.push(await renderPageToCanvas(pages[index], scale));
    }

    const width = Math.max(...rendered.map((canvas) => canvas.width));
    const height = rendered.reduce((sum, canvas) => sum + canvas.height, 0);
    const output = document.createElement("canvas");
    output.width = width;
    output.height = height;
    const context = output.getContext("2d", { alpha: false });
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    let y = 0;
    for (const canvas of rendered) {
      context.drawImage(canvas, Math.floor((width - canvas.width) / 2), y);
      y += canvas.height;
    }

    const blob = await canvasToBlob(output, "image/png");
    downloadBlob(blob, `${baseFileName()}-paginas-${pageLabel(pages)}.png`);
    setStatus("Imagen unida descargada correctamente.", "success");
  } catch (error) {
    console.error(error);
    setStatus("No se pudo generar la imagen. Prueba con una resolución menor.", "error");
  } finally {
    setBusy(false);
  }
}

async function exportSeparateImages() {
  const pages = getSelectedPages();
  if (!pages.length || busy) return;
  setBusy(true, "Preparando imágenes separadas…");

  try {
    const zip = new JSZip();
    const scale = Number(elements.qualitySelect.value);
    const digits = String(pdfDocument.numPages).length;
    for (let index = 0; index < pages.length; index += 1) {
      const pageNumber = pages[index];
      setStatus(`Convirtiendo página ${index + 1} de ${pages.length}…`);
      const canvas = await renderPageToCanvas(pageNumber, scale);
      const blob = await canvasToBlob(canvas, "image/png");
      zip.file(`${baseFileName()}-pagina-${String(pageNumber).padStart(digits, "0")}.png`, blob);
    }
    setStatus("Comprimiendo las imágenes…");
    const zipBlob = await zip.generateAsync({ type: "blob", compression: "DEFLATE" });
    downloadBlob(zipBlob, `${baseFileName()}-paginas-${pageLabel(pages)}.zip`);
    setStatus("Imágenes descargadas correctamente.", "success");
  } catch (error) {
    console.error(error);
    setStatus("No se pudieron generar las imágenes. Prueba con una resolución menor.", "error");
  } finally {
    setBusy(false);
  }
}

function getSelectedPages() {
  return [...selectedPages].sort((a, b) => a - b);
}

function canvasToBlob(canvas, type) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Canvas export failed"))), type);
  });
}

function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function baseFileName() {
  return currentFile.name.replace(/\.pdf$/i, "").replace(/[^a-zA-Z0-9áéíóúüñÁÉÍÓÚÜÑ_-]+/g, "-");
}

function pageLabel(pages) {
  return pages.length === pdfDocument.numPages ? "completo" : pages.join("-");
}

function setBusy(value, message) {
  busy = value;
  document.body.classList.toggle("is-busy", value);
  if (message) setStatus(message);
  elements.fileInput.disabled = value;
  elements.changeFile.disabled = value;
  elements.closeFile.disabled = value;
  elements.qualitySelect.disabled = value;
  elements.applyRange.disabled = value;
  updateSelectionUI();
}

function setStatus(message, type = "") {
  elements.status.textContent = message;
  elements.status.className = `status ${type}`.trim();
}

function showRangeError(message) {
  elements.rangeHelp.textContent = message;
  elements.rangeHelp.classList.add("error");
  elements.pageRange.setAttribute("aria-invalid", "true");
}

function clearRangeError() {
  elements.rangeHelp.textContent = "Separa páginas e intervalos con comas.";
  elements.rangeHelp.classList.remove("error");
  elements.pageRange.removeAttribute("aria-invalid");
}

function formatBytes(bytes) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
