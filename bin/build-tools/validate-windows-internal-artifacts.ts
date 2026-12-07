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

import path from 'path';

import {selectWindowsInternalInstallerFileNames} from './lib/windows-internal-artifacts';

async function writeValidatedInstallerOutputs(): Promise<void> {
  const expectedVersion = process.argv[2];
  if (expectedVersion === undefined) {
    throw new Error('Provide the expected numeric major.minor.build version.');
  }

  const artifactDirectory = 'wrap/dist';
  const artifactDirectoryEntries = await fs.readdir(artifactDirectory, {withFileTypes: true});
  const availableArtifactFileNames = artifactDirectoryEntries
    .filter(artifactDirectoryEntry => {
      return artifactDirectoryEntry.isFile();
    })
    .map(artifactDirectoryEntry => {
      return artifactDirectoryEntry.name;
    });
  const installerFileNames = selectWindowsInternalInstallerFileNames({availableArtifactFileNames, expectedVersion});
  const githubOutputFile = process.env.GITHUB_OUTPUT;
  if (githubOutputFile === undefined) {
    throw new Error('GITHUB_OUTPUT is required to pass validated artifact paths to the upload step.');
  }

  const setupExecutablePath = path.posix.join(artifactDirectory, installerFileNames.setupExecutableFileName);
  const setupMsiPath = path.posix.join(artifactDirectory, installerFileNames.setupMsiFileName);
  const githubOutput = [
    `setup_executable_name=${installerFileNames.setupExecutableFileName}`,
    `setup_executable_path=${setupExecutablePath}`,
    `setup_msi_name=${installerFileNames.setupMsiFileName}`,
    `setup_msi_path=${setupMsiPath}`,
  ].join('\n');
  await fs.appendFile(githubOutputFile, `${githubOutput}\n`);
}

function crash(error: unknown): void {
  const errorMessage = error instanceof Error ? error.message : String(error);
  console.error(errorMessage);
  process.exitCode = 1;
}

writeValidatedInstallerOutputs().catch(crash);
