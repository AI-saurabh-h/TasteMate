from typing import Literal

from fastapi import FastAPI
from pydantic import BaseModel

app = FastAPI(title="TasteMate AI API", version="1.0.0")


class HealthResponse(BaseModel):
    status: Literal["ok"]


@app.get("/health", operation_id="getHealth", response_model=HealthResponse)
def health() -> HealthResponse:
    return HealthResponse(status="ok")
