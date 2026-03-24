import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { WorkflowCommandError } from "@/modules/workflow/application/workflow-command-service";

export function getRouteErrorInfo(error: unknown): {
  code: string;
  statusCode: number;
  reasonCode: string;
} {
  if (error instanceof ZodError) {
    return {
      code: "VALIDATION_ERROR",
      statusCode: 400,
      reasonCode: "VALIDATION_ERROR",
    };
  }

  if (error instanceof WorkflowCommandError) {
    return {
      code: error.code,
      statusCode: error.statusCode,
      reasonCode: error.code,
    };
  }

  return {
    code: "INTERNAL_ERROR",
    statusCode: 500,
    reasonCode: "INTERNAL_ERROR",
  };
}

export function toRouteErrorResponse(error: unknown) {
  if (error instanceof ZodError) {
    return NextResponse.json(
      {
        error: "VALIDATION_ERROR",
        issues: error.issues,
      },
      { status: 400 },
    );
  }

  if (error instanceof WorkflowCommandError) {
    return NextResponse.json(
      {
        error: error.code,
        message: error.message,
      },
      { status: error.statusCode },
    );
  }

  return NextResponse.json(
    {
      error: "INTERNAL_ERROR",
      message: "Unexpected server error.",
    },
    { status: 500 },
  );
}
