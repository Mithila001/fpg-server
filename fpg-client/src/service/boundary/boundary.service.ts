import type { BuildableSpaceRequest, BuildableSpaceResult } from "../../types";
import { createApiUrl, readApiFailure, readResponseBody } from "../http";
import { BoundaryServiceError } from "./boundary.errors";
import { fromBuildableSpaceApiResponse, toBuildableSpaceApiRequest } from "./boundary.mapper";
import { assertBuildableSpaceRequest, parseBuildableSpaceResponse } from "./boundary.validators";

export const calculateBuildableSpace = async (
  request: BuildableSpaceRequest,
  options: { signal?: AbortSignal; fetchImplementation?: typeof fetch } = {},
): Promise<BuildableSpaceResult> => {
  const body = toBuildableSpaceApiRequest(request);
  assertBuildableSpaceRequest(body);
  let response: Response;
  try {
    response = await (options.fetchImplementation ?? fetch)(createApiUrl("buildable-space"), {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: options.signal,
    });
  } catch (cause) {
    throw new BoundaryServiceError({ kind: "transport", message: "Unable to communicate with the buildable-space API.", cause });
  }
  if (!response.ok) {
    const failure = await readApiFailure(response);
    throw new BoundaryServiceError({
      kind: "api_error", status: response.status,
      message: failure.message ?? "Buildable-space calculation failed.",
      code: failure.code, stage: failure.stage, details: failure.body,
    });
  }
  return fromBuildableSpaceApiResponse(parseBuildableSpaceResponse(await readResponseBody(response)));
};
