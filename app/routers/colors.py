"""Color combination library."""
from pathlib import Path

from fastapi import APIRouter, Request
from fastapi.responses import RedirectResponse
from fastapi.templating import Jinja2Templates

from app.auth import get_current_user, has_service_access

router = APIRouter(prefix="/colors", tags=["colors"])
templates = Jinja2Templates(directory=Path(__file__).resolve().parents[1] / "templates")


@router.get("")
@router.get("/", include_in_schema=False)
async def index(request: Request):
    user = await get_current_user(request)
    if not user:
        return RedirectResponse("/login", status_code=302)
    if not await has_service_access(user.id, "colors"):
        return RedirectResponse("/", status_code=302)
    return templates.TemplateResponse(request=request, name="colors/index.html", context={})
