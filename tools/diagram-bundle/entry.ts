/* The fixed-circuit diagram for the iPhone app. The app loads diagram.html in a small web view and
   calls drawFixed(json) with the fixed netlist and what was added or changed; this draws it with the
   very same code as the web page (src/ui/schematic.ts). Build: npm run build:diagram */
import { diagramSVG } from '../../src/ui/schematic';
import type { Netlist } from '../../src/engine/net';

interface Input { net: Netlist; added?: string[]; changed?: string[] }

(window as unknown as { drawFixed: (json: string) => Promise<string> }).drawFixed = async (json: string): Promise<string> => {
  const d = JSON.parse(json) as Input;
  const svg = await diagramSVG(d.net, { added: d.added, changed: d.changed });
  const el = document.getElementById('d');
  if (el) el.innerHTML = svg;
  return 'ok';
};
