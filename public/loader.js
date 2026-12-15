// Von Home Assistant als Panel-Modul geladen. Fragt die aktuelle Version ab: main.js bleibt im Cache, bis es wirklich eine neue gibt.
const base = new URL('./', import.meta.url);
const version = await fetch(new URL(`version.txt?ts=${Date.now()}`, base))
  .then((r) => (r.ok ? r.text() : Date.now()))
  .catch(() => Date.now());
import(new URL(`main.js?v=${String(version).trim()}`, base).href);
