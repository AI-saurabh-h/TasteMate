import { Controller, Get } from "@nestjs/common";
import { ApiOkResponse, ApiOperation } from "@nestjs/swagger";

@Controller("health")
export class HealthController {
  @Get()
  @ApiOperation({ operationId: "getHealth" })
  @ApiOkResponse({
    description: "The API is healthy",
    schema: {
      type: "object",
      required: ["status"],
      properties: { status: { type: "string", enum: ["ok"] } },
    },
  })
  check(): { status: "ok" } {
    return { status: "ok" };
  }
}
