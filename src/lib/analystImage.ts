export function analystImageName(team: string, date: string): string {
  const name = team.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'equipo';
  return `AS-PRO-SCOUT-${name}-${date.slice(0, 10)}.jpg`;
}

export async function createAnalystJpeg(sheet: HTMLElement, filename: string): Promise<File> {
  await document.fonts.ready;
  const embedded = new Map<string, Promise<string>>();
  const embedImage = async (source: string) => {
    if (source.startsWith('data:')) return source;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(source, { signal: controller.signal });
      if (!response.ok) throw new Error(`Error cargando escudo: HTTP ${response.status}`);
      const blob = await response.blob();
      return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Escudo no válido.'));
        reader.onerror = () => reject(reader.error || new Error('No se pudo leer el escudo.'));
        reader.readAsDataURL(blob);
      });
    } finally { window.clearTimeout(timer); }
  };
  await Promise.all(Array.from(sheet.querySelectorAll('img')).map(async image => {
    try {
      const source = image.currentSrc || image.src;
      let data = embedded.get(source);
      if (!data) { data = embedImage(source); embedded.set(source, data); }
      image.src = await data;
      await image.decode();
    }
    catch (error) {
      console.error('No se pudo preparar el escudo del informe:', error);
      throw new Error('No se pudo cargar el escudo. Reintenta la exportación cuando la imagen esté disponible.');
    }
  }));
  const width = Math.ceil(sheet.getBoundingClientRect().width);
  const height = Math.ceil(sheet.getBoundingClientRect().height);
  const pixelRatio = 3;
  if (!width || !height || width * height * pixelRatio ** 2 > 16_000_000 || height * pixelRatio > 16384) {
    throw new Error('El informe contiene demasiado texto para generar un JPG nítido en este móvil. Resume las notas y vuelve a intentarlo; no se ha recortado ningún contenido.');
  }
  const { toCanvas } = await import('html-to-image');
  const canvas = await toCanvas(sheet, {
    width, height, pixelRatio, backgroundColor: '#ffffff', skipFonts: true,
    style: {
      position: 'relative', left: '0', top: '0', margin: '0',
      // Computed logical insets also contain the offscreen position in Chromium.
      insetInlineStart: '0', insetInlineEnd: 'auto', insetBlockStart: '0', insetBlockEnd: 'auto',
    },
  });
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(value => value ? resolve(value) : reject(new Error('No se pudo crear el archivo JPG.')), 'image/jpeg', 0.95);
  });
  if (blob.type !== 'image/jpeg') throw new Error('El navegador no pudo generar un JPG. Prueba con un navegador actualizado.');
  return new File([blob], filename, { type: 'image/jpeg' });
}

export function canShareAnalystImage(file: File): boolean {
  return typeof navigator.share === 'function' && typeof navigator.canShare === 'function'
    && navigator.canShare({ files: [file] });
}
