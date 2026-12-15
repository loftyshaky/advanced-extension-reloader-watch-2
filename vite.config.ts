import type { ModuleFormat } from 'rolldown';

import path from 'node:path';

import appRoot from 'app-root-path';
import dts from 'unplugin-dts/vite';
import { defineConfig, esmExternalRequirePlugin, loadEnv } from 'vite';
import { viteStaticCopy } from 'vite-plugin-static-copy';

import { app_id } from './build/ts/app';

const app_root = appRoot.path.replaceAll(path.sep, path.posix.sep);

const config = defineConfig(({ mode }) => {
    const env = loadEnv(mode, process.cwd(), '');
    const dest_path: string = path.posix.join(app_root, 'dist');
    const paths = {
        ts: path.join(app_root, 'src', 'ts'),
    };
    const file_extension_prefix: string = ['cjs', 'umd'].includes(env.format) ? '' : 'm';

    return {
        resolve: { preserveSymlinks: true },
        build: {
            emptyOutDir: false,
            target: 'node16',
            lib: {
                entry: path.join(paths.ts, env.entry),
            },
            watch: {},
            sourcemap: mode === 'development',
            ...(env.format === 'es'
                ? {
                      license: {
                          fileName: 'dependencies.json',
                      },
                  }
                : {}),
            rolldownOptions: {
                output: [
                    {
                        format: env.format as ModuleFormat,
                        entryFileNames: `[name].${env.format}.${file_extension_prefix}js`,
                        ...(env.format === 'umd' ? { name: `${env.entry}_${app_id}` } : {}),
                        minify: mode === 'production',
                    },
                ],
            },
        },
        plugins: [
            env.entry !== 'listener' &&
                esmExternalRequirePlugin({
                    external: [
                        'socket.io',
                        'http',
                        'path',
                        'tty',
                        'child_process',
                        'events',
                        'fs',
                        'zlib',
                        'util',
                        'assert',
                        'stream',
                        'constants',
                        'crypto',
                        'querystring',
                        'timers',
                        'node:events',
                        'node:fs',
                        'node:fs/promises',
                        'node:path',
                        'node:stream',
                        'node:os',
                    ],
                }),
            env.format === 'es' && dts({ include: ['src/ts/**/*'] }),
            env.format === 'es' &&
                viteStaticCopy({
                    targets: [
                        {
                            src: [
                                path.posix.join(app_root, 'package.json'),
                                path.posix.join(app_root, 'README.md'),
                                path.posix.join(app_root, 'LICENSE.md'),
                            ],
                            dest: dest_path,
                            rename: { stripBase: true },
                        },
                    ],
                }),
        ],
    };
});

export default config;
