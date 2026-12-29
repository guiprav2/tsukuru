// The title screen: exchanges the license key for this device's token (helpers/license.js), and goes on to the editor.
import { startBridge, stopBridge } from '../helpers/bridge.js';
import { get } from '../helpers/db.js';
import { turnAway } from '../helpers/device.js';
import { activate } from '../helpers/license.js';

export default class Title {
  state = { key: '', error: '', busy: false };

  actions = {
    init: async () => {
      if (await turnAway()) return;
      startBridge((this._bridge = async (op, { key = '' } = {}) => {
        if (op === 'ops') return 'license.enter {key} types the license key and goes on to the editor';
        if (op !== 'license.enter') throw new Error(`There's no operation "${op}" on the title screen. "ops" lists them`);
        this.state.key = String(key);
        await this.actions.enter(), d.update();
        if (this.state.error) throw new Error(this.state.error);
        return {};
      }));
      this.state.key = (await get('license').catch(() => '')) || '';
      this.state.error = (await get('licenseNote').catch(() => '')) || '';
    },
    destroy: () => stopBridge(this._bridge),
    enter: async () => {
      if (this.state.busy) return;
      let key = this.state.key.trim();
      if (!key) return void (this.state.error = 'Type the key that came with your purchase.');
      this.state.busy = true, this.state.error = '';
      try { await activate(key); } catch (err) { return void (this.state.error = err.message); } finally { this.state.busy = false; }
      history.pushState(null, '', location.pathname.replace(/[^/]*$/, 'editor.html') + location.search);
    },
  };
}
