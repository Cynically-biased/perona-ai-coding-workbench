function showPdfPreview(container, media, name) {
  const panel = node('section', '', 'pdf-preview');
  panel.setAttribute('aria-label', name);
  const bar = node('div', '', 'pdf-toolbar');
  const pages = node('span', '', 'pdf-page-count');
  const status = node('p', 'Loading PDF…', 'view-state pdf-status');
  status.setAttribute('role', 'status');
  const viewport = node('div', '', 'pdf-viewport');
  viewport.tabIndex = 0;
  viewport.setAttribute('aria-label', 'PDF page');
  const paper = node('div', '', 'pdf-paper');
  viewport.append(paper);
  let page = 1;
  let scale = null;
  let load;
  let documentPdf;
  let drawing;
  let textLayer;
  let destroyed = false;
  let generation = 0;
  let fitScale = 1;
  const control = (label, action) => {
    const button = node('button', label);
    button.type = 'button';
    button.disabled = true;
    button.addEventListener('click', action);
    return button;
  };
  const pageInput = node('input');
  pageInput.type = 'number';
  pageInput.min = '1';
  pageInput.value = '1';
  pageInput.disabled = true;
  pageInput.setAttribute('aria-label', 'Page number');
  pageInput.addEventListener('change', () => selectPage(Number(pageInput.value)));
  function selectPage(number) {
    page = Math.max(1, Math.min(documentPdf.numPages, Math.trunc(number) || 1));
    viewport.scrollTo(0, 0);
    render();
  }
  const previous = control('Previous', () => selectPage(page - 1));
  const next = control('Next', () => selectPage(page + 1));
  const zoom = node('span');
  const zoomOut = control('−', () => changeZoom(-0.2));
  zoomOut.setAttribute('aria-label', 'Zoom out');
  const zoomIn = control('+', () => changeZoom(0.2));
  zoomIn.setAttribute('aria-label', 'Zoom in');
  const fit = control('Fit width', () => { scale = null; render(); });
  function changeZoom(delta) {
    scale = Math.max(0.25, Math.min(4, (scale ?? fitScale) + delta));
    render();
  }
  bar.append(previous, pageInput, pages, next, zoomOut, zoom, zoomIn, fit);
  panel.append(bar, status, viewport);
  container.append(panel);
  const observer = new ResizeObserver(() => {
    if (documentPdf && scale === null && viewport.clientWidth !== measuredWidth) render();
  });
  let measuredWidth;
  observer.observe(viewport);
  panel.disposePreview = () => {
    destroyed = true;
    observer.disconnect();
    drawing?.cancel();
    textLayer?.cancel();
    load?.destroy().catch(() => {});
  };
  let api;
  async function render() {
    const current = ++generation;
    drawing?.cancel();
    textLayer?.cancel();
    pageInput.value = String(page);
    previous.disabled = page === 1;
    next.disabled = page === documentPdf.numPages;
    try {
      const pdfPage = await documentPdf.getPage(page);
      if (destroyed || current !== generation) return;
      const natural = pdfPage.getViewport({ scale: 1 });
      measuredWidth = viewport.clientWidth;
      fitScale = Math.max(0.25, (measuredWidth - 28) / natural.width);
      const effectiveScale = scale ?? fitScale;
      const layout = pdfPage.getViewport({ scale: effectiveScale });
      zoom.textContent = Math.round(effectiveScale * 100) + '%';
      const canvas = node('canvas');
      const ratio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(16000000 / (layout.width * layout.height)));
      canvas.width = Math.max(1, Math.floor(layout.width * ratio));
      canvas.height = Math.max(1, Math.floor(layout.height * ratio));
      canvas.style.width = paper.style.width = layout.width + 'px';
      canvas.style.height = paper.style.height = layout.height + 'px';
      paper.style.setProperty('--total-scale-factor', String(layout.scale));
      const layer = node('div', '', 'pdf-text-layer');
      paper.replaceChildren(canvas, layer);
      drawing = pdfPage.render({ canvas, viewport: layout, transform: [ratio, 0, 0, ratio, 0, 0] });
      await drawing.promise;
      if (destroyed || current !== generation) return;
      status.hidden = true;
      textLayer = new api.TextLayer({ textContentSource: pdfPage.streamTextContent(), container: layer, viewport: layout });
      // Keep the rendered page available when text extraction is unsupported.
      await textLayer.render().catch(() => {});
    } catch (error) {
      if (!destroyed && current === generation) {
        status.textContent = readableError(error);
        status.hidden = false;
      }
    }
  }

  (async () => {
    const library = new URL('node_modules/pdfjs-dist/', document.baseURI);
    api = await import(new URL('build/pdf.mjs', library).href);
    if (destroyed) return;
    api.GlobalWorkerOptions.workerSrc = new URL('build/pdf.worker.mjs', library).href;
    const source = media.url.startsWith('data:')
      ? { data: Uint8Array.fromBase64(media.url.split(',')[1]) }
      : { url: media.url };
    load = api.getDocument({ ...source, isEvalSupported: false, cMapPacked: true,
      cMapUrl: new URL('cmaps/', library).href, standardFontDataUrl: new URL('standard_fonts/', library).href,
      wasmUrl: new URL('wasm/', library).href });
    documentPdf = await load.promise;
    if (destroyed) return;
    pageInput.disabled = zoomOut.disabled = zoomIn.disabled = fit.disabled = false;
    pageInput.max = String(documentPdf.numPages);
    pages.textContent = 'of ' + documentPdf.numPages;
    await render();
  })().catch(error => {
    if (!destroyed) status.textContent = readableError(error);
  });
}
