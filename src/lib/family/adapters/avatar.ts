import { DEFAULT_AVATAR, type AvatarParams } from "../types";

export interface PhotoInput {
  data: Uint8Array;
  mimeType: string;
}

export interface AvatarGenerator {
  readonly name: "gemini" | "mock";
  /** Estimate cartoon part parameters from photos. Never generates a face image. */
  estimateParams(photos: PhotoInput[]): Promise<AvatarParams>;
}

export class MockAvatarGenerator implements AvatarGenerator {
  readonly name = "mock" as const;
  async estimateParams(): Promise<AvatarParams> {
    return { ...DEFAULT_AVATAR };
  }
}
