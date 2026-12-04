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

export interface SelectWindowsInternalArtifactFileNamesOptions {
  availableArtifactFileNames: readonly string[];
  expectedVersion: string;
}

export function selectWindowsInternalArtifactFileNames(
  options: SelectWindowsInternalArtifactFileNamesOptions,
): string[] {
  const {availableArtifactFileNames, expectedVersion} = options;

  if (!/^\d+\.\d+\.\d+$/.test(expectedVersion)) {
    throw new Error(`Expected a numeric major.minor.build version, got "${expectedVersion}".`);
  }

  const requiredArtifactFileNames = [
    'WireInternal-Setup.exe',
    `WireInternal-${expectedVersion}-full.nupkg`,
    'RELEASES',
    `WireInternal-${expectedVersion}-x64.msi`,
    'WireInternal-Setup.msi',
  ];
  const availableArtifactFileNameByLowercase = new Map<string, string>();
  for (const availableArtifactFileName of availableArtifactFileNames) {
    const lowercaseFileName = availableArtifactFileName.toLowerCase();
    if (availableArtifactFileNameByLowercase.has(lowercaseFileName)) {
      throw new Error(`Multiple files match Windows Internal artifact "${availableArtifactFileName}".`);
    }
    availableArtifactFileNameByLowercase.set(lowercaseFileName, availableArtifactFileName);
  }

  const missingArtifactFileNames = requiredArtifactFileNames.filter(artifactFileName => {
    return !availableArtifactFileNameByLowercase.has(artifactFileName.toLowerCase());
  });

  if (missingArtifactFileNames.length > 0) {
    throw new Error(`Missing required Windows Internal artifacts: ${missingArtifactFileNames.join(', ')}.`);
  }

  return requiredArtifactFileNames.map(artifactFileName => {
    return availableArtifactFileNameByLowercase.get(artifactFileName.toLowerCase())!;
  });
}
