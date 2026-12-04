import 'engine.io';

import type { Options } from './interfaces';

import { createServer } from 'http';
import path from 'path';

import { parse } from 'acorn';
import chokidar from 'chokidar';
import { redBright } from 'colorette';
import fs from 'fs-extra';
import kill from 'kill-port';
import isNil from 'lodash/isNil';
import { Server } from 'socket.io';

import type { t } from '@loftyshaky/shared/shared_clean';

import { allowed_advanced_extension_reloader_origins } from './allowed_advanced_extension_reloader_ids';

/**
 *
 * @param code content of a JavaScript file
 */
function validateJsCode(code: string): boolean {
    try {
        parse(code, { ecmaVersion: 'latest', sourceType: 'script' });

        // oxlint-disable-next-line no-unused-vars
    } catch (error_obj: unknown) {
        return false;
    }

    try {
        parse(code, { ecmaVersion: 'latest', sourceType: 'module' });
        // oxlint-disable-next-line no-unused-vars
    } catch (error_obj: unknown) {
        return false;
    }

    return true;
}

export class Reloader {
    private port: number = 7220;
    private watch_dir: string = 'src';
    private firefox_advanced_extension_reloader_internal_uuids: string[] = [];

    private httpserver = createServer();
    private io: Server;

    private changed_files: string[] = [];
    private reload_attempts: number = 0;
    private is_connected_to_advanced_extension_reloader: boolean = false;

    public constructor(options?: {
        port?: number;
        watch_dir?: string;
        firefox_advanced_extension_reloader_internal_uuids?: string[];
    }) {
        this.port = options && options.port ? options.port : this.port;
        this.watch_dir = options && options.watch_dir ? options.watch_dir : this.watch_dir;
        this.firefox_advanced_extension_reloader_internal_uuids =
            options && options.firefox_advanced_extension_reloader_internal_uuids
                ? options.firefox_advanced_extension_reloader_internal_uuids
                : this.firefox_advanced_extension_reloader_internal_uuids;

        this.httpserver = createServer();
        this.io = new Server(this.httpserver, {
            cors: {
                origin: [
                    ...allowed_advanced_extension_reloader_origins,
                    ...this.firefox_advanced_extension_reloader_internal_uuids.map(
                        (uuid: string) => `moz-extension://${uuid}`,
                    ),
                ],
            },
        });

        // kill process running on port
        kill(this.port, 'tcp')
            .then(() => {
                this.listen();
            })
            .catch(() => {
                // Fix crash on linux due to "kill" method's promise from the "kill-port" package being rejected. See https://github.com/loftyshaky/clear-new-tab/issues/14 and https://github.com/loftyshaky/advanced-extension-reloader/issues/3

                this.listen();
            });
    }

    private listen = (): void => {
        const io = this.httpserver.listen(this.port, () => {
            // Track connections
            this.io.on('connection', (socket) => {
                this.is_connected_to_advanced_extension_reloader = true;
                this.reload_attempts = 0;

                socket.on('disconnect', () => {
                    this.is_connected_to_advanced_extension_reloader = false;
                    this.reload_attempts = 0;
                });
            });
        });

        //> probably never get to this point since now I use kill-port above
        io.on('error', (error) => {
            console.log(
                redBright(
                    `[Advanced Extension Reloader Watch 2 error] Unable to connect to port ${this.port}.`,
                ),
            );

            console.log(error);

            process.exit(1);
        });
        //< probably never get to this point since now I use kill-port above;
    };

    public watch = ({
        callback,
    }: {
        callback?: () => void; // Used in advanced-extension-reloader-watch-1
    } = {}): void => {
        try {
            const watch_callback = (file_path: string | undefined): void => {
                if (!isNil(file_path)) {
                    this.changed_files.push(path.resolve(file_path));

                    if (!isNil(callback)) {
                        callback();
                    }
                }
            };

            const watcher = chokidar.watch(this.watch_dir, { ignoreInitial: true });

            watcher
                .on('add', watch_callback)
                .on('change', watch_callback)
                .on('unlink', watch_callback);
        } catch {
            console.log(
                redBright(
                    "[Advanced Extension Reloader Watch 2 error] Directory provided in the watch_dir property doesn't exist.",
                ),
            );

            process.exit(1);
        }
    };

    public reload = ({
        extension_id,
        hard = true,
        all_tabs = false,
        always_open_popup = false,
        play_notifications = false,
        validate_javascript = false,
        min_interval_between_extension_reloads = 500,
        delay_after_extension_reload = 1000,
        delay_after_tab_reload = 2000,
        listen_message_response_timeout = 400,
        manifest_path = false,
        hard_paths = [],
        soft_paths = [],
        all_tabs_paths = [],
        one_tab_paths = [],
        always_open_popup_paths = [],
    }: Options = {}): boolean => {
        let code_is_valid: boolean = false;

        if (this.is_connected_to_advanced_extension_reloader) {
            this.reload_attempts = 0;

            const check_if_manifest_json_is_valid = (): boolean => {
                let manifest_json_is_valid_2: boolean = true;

                if (manifest_path !== false) {
                    const manifest_path_absolute: string =
                        typeof manifest_path === 'string'
                            ? path.normalize(manifest_path)
                            : path.resolve(this.watch_dir, 'manifest.json');

                    const manifest_json: t.AnyRecord = fs.readJsonSync(manifest_path_absolute, {
                        throws: false,
                    });

                    manifest_json_is_valid_2 = manifest_json !== null;

                    if (!manifest_json_is_valid_2) {
                        if (play_notifications) {
                            this.play_manifest_error_notification({ extension_id });
                        }

                        console.log(
                            redBright(
                                '[Advanced Extension Reloader Watch 2 error] manifest.json is not valid. Extension was not reloaded.',
                            ),
                        );
                    }
                }

                return manifest_json_is_valid_2;
            };

            const check_if_code_is_valid = (...checkedFiletypes: string[]): boolean => {
                checkedFiletypes = checkedFiletypes.map((filetype) => filetype.toLowerCase());

                function fileIsValid(filePath: string, checkedFiletyped: string): boolean {
                    const filename: string = path.normalize(filePath);

                    if (checkedFiletyped === 'js') {
                        const code = fs.readFileSync(filename, 'utf8');
                        if (!validate_javascript || validateJsCode(code)) {
                            return true;
                        }
                    }
                    return true;
                }
                const errorFiletypes = checkedFiletypes.filter((filetype) =>
                    this.changed_files
                        .filter(
                            (filePath) =>
                                filePath.endsWith(filetype) ||
                                (filetype === 'js' && filePath.endsWith('.mjs')),
                        )
                        .some((filePath) => !fileIsValid(filePath, filetype)),
                );
                if (errorFiletypes.length === 0) {
                    return true;
                }

                if (play_notifications) {
                    this.play_error_notification({ extension_id });
                }

                console.log(
                    redBright(
                        `[Advanced Extension Reloader Watch 2 error${errorFiletypes.length > 1 ? 's' : ''}] ${errorFiletypes
                            .map(
                                (type) =>
                                    ({
                                        js: 'JavaScript',
                                        html: 'HTML',
                                    })[type] ?? type,
                            )
                            .join(
                                ', ',
                            )} ${errorFiletypes.length > 1 ? 'are' : 'is'} not valid. Extension was not reloaded.`,
                    ),
                );
                return false;
            };

            const hard_final = hard
                ? this.check_if_matched_filename({
                      val: hard,
                      paths: soft_paths,
                  })
                : this.check_if_matched_filename({
                      val: hard,
                      paths: hard_paths,
                  });

            const all_tabs_final = all_tabs
                ? this.check_if_matched_filename({
                      val: all_tabs,
                      paths: one_tab_paths,
                  })
                : this.check_if_matched_filename({
                      val: all_tabs,
                      paths: all_tabs_paths,
                  });

            const always_open_popup_final = this.check_if_need_to_open_popup({
                val: always_open_popup,
                paths: always_open_popup_paths,
            });

            const manifest_json_is_valid = check_if_manifest_json_is_valid();

            code_is_valid = manifest_json_is_valid && check_if_code_is_valid('html', 'js');

            if (code_is_valid) {
                this.io.sockets.emit('reload_app', {
                    extension_id,
                    hard: hard_final,
                    all_tabs: all_tabs_final,
                    always_open_popup: always_open_popup_final,
                    play_notifications,
                    min_interval_between_extension_reloads,
                    delay_after_extension_reload,
                    delay_after_tab_reload,
                    listen_message_response_timeout,
                });
            }

            this.changed_files = [];
        } else if (this.reload_attempts <= 50) {
            // If not connected to Advanced Extension Reloader extension now try to reload after delay again. See advanced-extension-reloader watch.ts
            this.reload_attempts += 1;

            setTimeout(() => {
                this.reload({
                    extension_id,
                    hard,
                    all_tabs,
                    always_open_popup,
                    play_notifications,
                    min_interval_between_extension_reloads,
                    delay_after_extension_reload,
                    delay_after_tab_reload,
                    listen_message_response_timeout,
                    manifest_path,
                    hard_paths,
                    soft_paths,
                    all_tabs_paths,
                    one_tab_paths,
                    always_open_popup_paths,
                });
            }, 100);
        }

        return code_is_valid;
    };

    public play_error_notification = ({ extension_id }: { extension_id?: string } = {}): void => {
        this.io.sockets.emit('play_error_notification', {
            extension_id,
        });
    };

    private play_manifest_error_notification = ({
        extension_id,
    }: { extension_id?: string } = {}): void => {
        this.io.sockets.emit('play_manifest_error_notification', {
            extension_id,
        });
    };

    private check_if_matched_filename = ({
        val,
        paths,
    }: {
        val: boolean;
        paths: string[];
    }): boolean => {
        const match_val = this.match_val({ paths_1: this.changed_files, paths_2: paths });

        if (match_val && paths.length !== 0) {
            return !val;
        }

        return val;
    };

    private check_if_need_to_open_popup = ({
        val,
        paths,
    }: {
        val: boolean;
        paths: string[];
    }): boolean => {
        const match_val = this.match_val({ paths_1: this.changed_files, paths_2: paths });
        const open_popup_on_cond: boolean = val && paths.length !== 0;

        if (open_popup_on_cond) {
            return val && match_val && paths.length !== 0;
        }

        return val;
    };

    private match_val = ({
        paths_1,
        paths_2,
    }: {
        paths_1: string[];
        paths_2: string[];
    }): boolean => {
        const match_val = paths_1.some((path_1) =>
            paths_2.some((path_2) => path.normalize(path_1).includes(path.normalize(path_2))),
        );

        return match_val;
    };
}
