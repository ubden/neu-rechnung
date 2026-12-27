/* Klassischer Thread: SaxonJS verträgt den strengen Modus von Modulen nicht. Es wird hier unverändert geladen, der Prüfer danach als Modul. */
var global = self, module = { exports: {} }, exports = module.exports, process = { env: {}, platform: 'browser', versions: {} }
var require = function (name) { return { url: { URL: URL, fileURLToPath: String }, util: { TextEncoder: TextEncoder, TextDecoder: TextDecoder }, stream: { Stream: function () {} }, path: { resolve: function () { return '/' }, sep: '/' } }[name] || {} }
onmessage = function (e) {
  onmessage = null
  try { importScripts('SaxonJS2N.js') } catch (x) { e.data.port.postMessage({ failed: String(x) }); return }
  self.saxon = module.exports
  // Bibliotheken erkennen sonst fälschlich Node.
  module = exports = require = undefined
  import(e.data.url).then(function () { self.startChecker(e.data.base, e.data.port) }, function (x) { e.data.port.postMessage({ failed: String(x) }) })
}
