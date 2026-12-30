from __future__ import annotations

import logging
import asyncio
from contextlib import asynccontextmanager
import os

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.application.jobs import GenerationJobManager
from app.configuration import load_configuration
from app.api.routes import ApiError, router
from app.api.events import router as events_router


def configured_origins() -> list[str]:
    value = os.getenv(
        "FPG_CORS_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173",
    )
    return [origin.strip() for origin in value.split(",") if origin.strip()]


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.server_configuration = await asyncio.to_thread(load_configuration)
    app.state.generation_jobs = GenerationJobManager(settings=app.state.server_configuration.jobs, policy=app.state.server_configuration.generation_policy)
    try:
        yield
    finally:
        await asyncio.to_thread(app.state.generation_jobs.close)


app = FastAPI(title="FPG Server", version="1.0.0-beta.1", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=configured_origins(),
    allow_credentials=True,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Accept", "Authorization", "Content-Type"],
)
log = logging.getLogger(__name__)
app.include_router(router)
app.include_router(events_router)


@app.exception_handler(ApiError)
async def api_error(request: Request, exc: ApiError):
    return error_response(exc.status, exc.code, exc.message)


def error_response(status: int, code: str, message: str):
    return JSONResponse(
        status_code=status,
        content={"code": code, "message": message},
    )


@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, exc: RequestValidationError):
    return error_response(422, "invalid_request", "The request is invalid.")


@app.exception_handler(StarletteHTTPException)
async def http_error(request: Request, exc: StarletteHTTPException):
    code = "not_found" if exc.status_code == 404 else "http_error"
    return error_response(exc.status_code, code, str(exc.detail))


@app.exception_handler(Exception)
async def unexpected_error(request: Request, exc: Exception):
    log.exception("Unhandled request error")
    return error_response(500, "internal_error", "The request could not be completed.")


@app.get("/health")
async def health():
    return {"status": "ok"}


@app.get("/ready")
async def ready():
    return {"status": "ready"}
