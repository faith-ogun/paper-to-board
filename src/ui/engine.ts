/* The status pill in the header: is the on-device model here? Shared by both pages. */
import { inFrame, type DeviceStatus } from '../ai/device';
import { $ } from './dom';

export interface EngineOpts { progress?: number; textOnly?: boolean }

export function engineLine(d: DeviceStatus, o: EngineOpts = {}): { cls: string; text: string } {
  switch (d) {
    case 'available': return { cls: 'dev', text: 'On-device model ready: your sketch is read on this computer' };
    case 'downloading': return { cls: 'wait', text: o.progress != null ? 'Downloading the on-device model: ' + Math.round(o.progress * 100) + '%' : 'On-device model downloading: the cloud reads until it is done' };
    case 'downloadable': return { cls: 'wait', text: 'On-device model not downloaded: the cloud reads for now' };
    case 'unavailable': return { cls: 'cloud', text: o.textOnly ? 'This Chrome\'s on-device model cannot read pictures: the cloud reads drawings' : 'This computer cannot run the on-device model: the cloud reads drawings' };
    default: return { cls: 'cloud', text: inFrame() ? 'On-device model blocked in this embedded view: the cloud reads drawings' : 'No on-device model in this browser: the cloud reads drawings' };
  }
}

export function paintEngine(d: DeviceStatus, o: EngineOpts = {}): void {
  const r = engineLine(d, o);
  $('#engineDot').className = 'dot ' + r.cls;
  $('#engineText').textContent = r.text;
}
