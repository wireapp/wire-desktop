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

import fs from 'fs-extra';

import {calculateInternalBuildVersion} from './lib/internal-build-version';

async function setInternalBuildVersion(): Promise<void> {
  const buildNumberOffset = process.env.BUILD_NUMBER_OFFSET;
  const buildNumberOffsetVariableName = process.env.BUILD_NUMBER_OFFSET_VARIABLE_NAME ?? 'BUILD_NUMBER_OFFSET';
  const workflowRunNumber = process.env.GITHUB_RUN_NUMBER;
  if (buildNumberOffset === undefined || buildNumberOffset.length === 0) {
    throw new Error(`Set the ${buildNumberOffsetVariableName} GitHub Actions variable before running this workflow.`);
  }
  if (workflowRunNumber === undefined) {
    throw new Error('GitHub Actions did not provide a run number.');
  }

  const wireConfiguration: unknown = await fs.readJson('electron/wire.json');
  if (
    typeof wireConfiguration !== 'object' ||
    wireConfiguration === null ||
    !('version' in wireConfiguration) ||
    typeof wireConfiguration.version !== 'string'
  ) {
    throw new Error('electron/wire.json must contain a string version.');
  }

  const requireWindowsMsiVersion = process.argv.includes('--windows-msi-version');
  const internalBuildVersion = calculateInternalBuildVersion({
    baseVersion: wireConfiguration.version,
    buildNumberOffset,
    requireWindowsMsiVersion,
    workflowRunNumber,
  });
  const githubEnvironmentFile = process.env.GITHUB_ENV;
  const githubOutputFile = process.env.GITHUB_OUTPUT;
  if (githubEnvironmentFile === undefined || githubOutputFile === undefined) {
    throw new Error('GitHub Actions environment and output files are required to share the calculated version.');
  }

  const environmentValues = [`BUILD_NUMBER=${internalBuildVersion.buildNumber}`];
  if (requireWindowsMsiVersion) {
    environmentValues.push(`WIRE_INTERNAL_NUMERIC_VERSION=${internalBuildVersion.numericVersion}`);
  }
  await fs.appendFile(githubEnvironmentFile, `${environmentValues.join('\n')}\n`);

  const outputValues = [
    `build_number=${internalBuildVersion.buildNumber}`,
    `packaged_version=${internalBuildVersion.packagedVersion}`,
  ].join('\n');
  await fs.appendFile(githubOutputFile, `${outputValues}\n`);
}

void setInternalBuildVersion().catch((error: unknown) => {
  const errorMessage = error instanceof Error ? error.message : String(error);
  console.error(errorMessage);
  process.exitCode = 1;
});
