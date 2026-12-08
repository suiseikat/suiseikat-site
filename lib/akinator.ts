import "server-only";
import { AkinatorService } from "./akinator-service";
import { AkinatorWebClient } from "./akinator-web-client";

const globals = globalThis as typeof globalThis & { siteAkinatorWeb?: AkinatorService };
export const akinator = globals.siteAkinatorWeb ??= new AkinatorService(region => new AkinatorWebClient(region));
