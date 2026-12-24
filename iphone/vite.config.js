export default {
  worker: { format: 'es' },
  build: { target: 'safari16.4', chunkSizeWarningLimit: 1400 },
  optimizeDeps: { exclude: ['pdfjs-dist', 'onnxruntime-web', 'phonemizer'] },
}
