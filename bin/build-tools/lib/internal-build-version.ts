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

export interface CalculateInternalBuildVersionOptions {
  baseVersion: string;
  buildNumberOffset: string;
  requireWindowsMsiVersion?: boolean;
  workflowRunNumber: string;
}

export interface InternalBuildVersion {
  buildNumber: number;
  numericVersion: string;
  packagedVersion: string;
}

export function calculateInternalBuildVersion(options: CalculateInternalBuildVersionOptions): InternalBuildVersion {
  const {baseVersion, buildNumberOffset, requireWindowsMsiVersion = false, workflowRunNumber} = options;

  if (!/^\d+\.\d+\.\d+$/.test(baseVersion)) {
    throw new Error(`Expected a numeric major.minor.patch base version, got "${baseVersion}".`);
  }

  const parsedBuildNumberOffset = parseNonNegativeInteger(buildNumberOffset, 'Build number offset');
  const parsedWorkflowRunNumber = parseNonNegativeInteger(workflowRunNumber, 'GitHub Actions run number');
  const buildNumber = parsedBuildNumberOffset + parsedWorkflowRunNumber;

  if (!Number.isSafeInteger(buildNumber)) {
    throw new Error('The combined internal build number exceeds the supported range.');
  }

  if (requireWindowsMsiVersion) {
    const windowsMsiBaseVersion = /^(\d+)\.(\d+)\.0$/.exec(baseVersion);
    if (windowsMsiBaseVersion === null) {
      throw new Error('Windows MSI builds require an electron/wire.json version in major.minor.0 format.');
    }

    const majorVersion = Number(windowsMsiBaseVersion[1]);
    const minorVersion = Number(windowsMsiBaseVersion[2]);
    if (majorVersion > 255 || minorVersion > 255) {
      throw new Error('Windows MSI major and minor versions must not exceed 255.');
    }
    if (buildNumber > 65535) {
      throw new Error('Windows MSI build numbers must not exceed 65535.');
    }
  }

  const versionWithoutTrailingZeroPatch = baseVersion.replace(/\.0$/, '');
  const numericVersion = `${versionWithoutTrailingZeroPatch}.${buildNumber}`;

  return {
    buildNumber,
    numericVersion,
    packagedVersion: `${numericVersion}-internal`,
  };
}

function parseNonNegativeInteger(value: string, label: string): number {
  if (!/^\d+$/.test(value)) {
    throw new Error(`${label} must be a non-negative integer.`);
  }

  const parsedValue = Number(value);
  if (!Number.isSafeInteger(parsedValue)) {
    throw new Error(`${label} exceeds the supported integer range.`);
  }

  return parsedValue;
}
