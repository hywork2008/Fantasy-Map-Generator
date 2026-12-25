import type { DataTopic } from "../worldTopics";

/**
 * A narrowly registered extension-owned writer. The host owns commit creation
 * and topic invalidation; the extension must validate its unknown payload
 * before changing only data it owns.
 */
export interface ExtensionCommandDefinition {
  readonly extensionId: string;
  readonly name: string;
  /** Additional known topics written by this command during the compatibility period. */
  readonly topics?: readonly DataTopic[];
  readonly execute: (payload: unknown) => {
    readonly changed: boolean;
    readonly result?: unknown;
  };
}

export interface ExtensionCommandRequest {
  readonly extensionId: string;
  readonly name: string;
  readonly payload: unknown;
}

export interface ExtensionCommand {
  readonly type: "extension.command";
  readonly payload: ExtensionCommandRequest;
}
