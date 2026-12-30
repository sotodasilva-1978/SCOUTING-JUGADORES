import imageCompression from 'browser-image-compression';

export async function compressClubLogo(file: File): Promise<File> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Selecciona un archivo de imagen para el escudo.');
  }
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        const error = new Error('La compresión del escudo ha tardado demasiado. Prueba con una imagen PNG o JPG más pequeña.');
        reject(error);
        controller.abort(error);
      }, 20000);
    });
    // El worker predeterminado importa la librería desde un CDN externo.
    return await Promise.race([
      imageCompression(file, {
        maxSizeMB: 0.08,
        maxWidthOrHeight: 300,
        useWebWorker: false,
        initialQuality: 0.85,
        fileType: 'image/png',
        signal: controller.signal,
      }),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
  }
}
