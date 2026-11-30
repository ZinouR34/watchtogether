import { FakeMediaGateway } from "./fake-media-gateway";

/** Shared fake SFU used by every integration test (registered in tests/integration/setup.ts). */
export const media = new FakeMediaGateway();
