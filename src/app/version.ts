import packageJson from '../../package.json' with { type: 'json' };

// The version of the tool, which an edited document names when it is saved.
export const TOOL_VERSION: string = packageJson.version;
