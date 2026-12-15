"""Website and API from one server: pages at /, API at /api.

    SITE_DIR=../frontend/out uvicorn app.site:site
The website is built with STATIC_SITE=1 and NEXT_PUBLIC_API_URL=/api.
"""
from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.responses import RedirectResponse
from fastapi.staticfiles import StaticFiles

from .config import settings
from .main import _shutdown, _startup, app


class Pages(StaticFiles):
    """/jobs is the file jobs.html."""

    def lookup_path(self, path: str):
        found = super().lookup_path(path)
        return found if found[1] else super().lookup_path(f"{path}.html")


@asynccontextmanager
async def _lifespan(_: FastAPI):
    """A mounted app's own startup hooks don't run, so they are called here."""
    await _startup()
    yield
    await _shutdown()


site = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, lifespan=_lifespan)
site.mount("/api", app)


@site.get("/", include_in_schema=False)
def home() -> RedirectResponse:
    return RedirectResponse("/dashboard")


site.mount("/", Pages(directory=settings.site_dir or "site"))
