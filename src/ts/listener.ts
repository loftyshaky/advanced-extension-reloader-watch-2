import type { Browser, Runtime } from 'webextension-polyfill';

import { allowed_advanced_extension_reloader_ids } from './allowed_advanced_extension_reloader_ids';

// oxlint-disable-next-line typescript/no-explicit-any
const gl = self as Record<string, any>;
const we: Browser =
    // oxlint-disable-next-line typescript/no-explicit-any
    typeof gl.chrome !== 'undefined' && (gl as Record<string, any>).chrome.runtime
        ? gl.chrome
        : gl.browser;

we.runtime.onMessageExternal.addListener(
    // oxlint-disable-next-line typescript/no-explicit-any
    (msg: any, sender: Runtime.MessageSender): boolean | Promise<any> => {
        const msg_str: string = msg.msg;
        const sender_is_advanced_extension_reloader_extension: boolean = sender.id
            ? allowed_advanced_extension_reloader_ids.includes(sender.id)
            : false;
        console.log(sender.id, sender_is_advanced_extension_reloader_extension, sender);
        if (sender_is_advanced_extension_reloader_extension) {
            if (msg_str === 'reload_extension') {
                we.runtime.reload();

                return true;
            } else if (msg_str === 'open_popup') {
                return we.action
                    .openPopup()
                    .then(() => true)
                    .catch(() => undefined);
            } else if (msg_str === 'check_if_popup_is_open') {
                return we.runtime
                    .getContexts({ contextTypes: ['POPUP'] })
                    .then((contexts: Runtime.ExtensionContext[]) => contexts.length !== 0)
                    .catch(() => undefined);
            }
        }

        return false;
    },
);
