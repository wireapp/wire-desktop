/*
 * Wire
 * Copyright (C) 2026 Wire Swiss GmbH
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program. If not, see http://www.gnu.org/licenses/.
 *
 */

import {rspack, type Configuration} from '@rspack/core';

import {fileURLToPath} from 'node:url';

type BuildEnvironment = {
  production?: boolean;
};

const projectDirectory = fileURLToPath(new URL('.', import.meta.url));

function createConfiguration(environment: BuildEnvironment = {}): Configuration {
  const isProductionBuild = environment.production === true;

  return {
    context: projectDirectory,
    devtool: isProductionBuild ? undefined : 'eval-cheap-source-map',
    entry: './electron/renderer/src/index.tsx',
    externals: {
      'fs-extra': '{}',
    },
    mode: isProductionBuild ? 'production' : 'development',
    module: {
      rules: [
        {
          exclude: /node_modules/,
          test: /\.[jt]sx?$/,
          use: {
            loader: 'builtin:swc-loader',
            options: {
              detectSyntax: 'auto',
              env: {
                coreJs: '3.49.0',
                mode: 'usage',
                targets: ['chrome >= 78'],
              },
              isModule: 'unknown',
              jsc: {
                transform: {
                  react: {
                    development: !isProductionBuild,
                    runtime: 'automatic',
                  },
                },
              },
              sourceMaps: !isProductionBuild,
            },
          },
        },
        {
          test: /\.css$/,
          type: 'css/auto',
        },
      ],
    },
    output: {
      clean: true,
      cssFilename: 'bundle.css',
      filename: 'bundle.js',
      path: fileURLToPath(new URL('./electron/renderer/dist', import.meta.url)),
    },
    plugins: isProductionBuild
      ? [
          new rspack.DefinePlugin({
            'process.env': {
              NODE_ENV: '"production"',
            },
          }),
        ]
      : undefined,
    resolve: {
      extensions: ['.js', '.jsx', '.json', '.ts', '.tsx'],
    },
    stats: 'errors-only',
    target: 'electron-renderer',
  };
}

export default createConfiguration;
