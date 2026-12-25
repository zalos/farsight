import type { StringEntry } from './strings.js';

export const DESIGN_STRINGS: Record<string, StringEntry> = {
  'design.imageDeclared': { hud: 'image declared', professional: 'image declared', define: 'The design names an image reference. This declaration does not prove that image bytes are available on this machine or from the provider.' },
  'design.fallbackPages': { hud: 'fallback pages', professional: 'fallback pages', define: 'Pages that handle unmatched addresses. Unless the design names them, these pages are listed separately and do not count as missing design.' },
};
