from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False, str_strip_whitespace=True)


class Login(Input):
    email: str = Field(pattern=r"^[^@\s]{1,64}@[^@\s]+\.[^@\s]+$", max_length=254)
    password: str = Field(min_length=10, max_length=200)
    name: str = Field(default="", max_length=80)


class Recover(Input):
    email: str = Field(max_length=254, default="")
    token: str = Field(default="", max_length=150)
    password: str = Field(default="", max_length=200)


class Profile(Input):
    name: str = Field(min_length=1, max_length=80)
    settings: dict = Field(default_factory=dict)


class Meta(Input):
    name: str | None = Field(None, min_length=1, max_length=200)
    place: str | None = Field(None, max_length=128)
    date: str | None = Field(None, max_length=32)
    source: str | None = Field(None, max_length=200)
    rights: str | None = Field(None, max_length=200)
    notes: str | None = Field(None, max_length=12000)
    transcript: str | None = Field(None, max_length=300000)
    tags: str | None = Field(None, max_length=400)
    folder: str | None = Field(None, max_length=100)
    favorite: bool | None = None
    trash: bool | None = None


class Step(Input):
    op: str = Field(max_length=32)
    value: float = Field(default=0, ge=-10000, le=30000)
    x: float = Field(default=50, ge=0, le=100)
    y: float = Field(default=50, ge=0, le=100)
    height: float = Field(default=75, ge=1, le=100)
    end: float = Field(default=10, gt=0, le=7200)


class Process(Input):
    steps: list[Step] = Field(max_length=30)
    fmt: str = Field(max_length=5)
    page: int = Field(default=0, ge=0, le=299)
    quality: int = Field(default=90, ge=10, le=100)
    parent: str | None = Field(None, max_length=32)


class Group(Input):
    kind: Literal[
        "album",
        "family",
        "person",
        "event",
        "exhibit",
        "workflow",
        "project",
        "organization",
        "message",
        "marker",
        "story",
        "filter",
        "backdrop",
    ]
    name: str = Field(min_length=1, max_length=120)
    details: dict = Field(default_factory=dict)
    items: list[str] = Field(default_factory=list, max_length=500)

    @field_validator("items")
    @classmethod
    def unique_items(cls, v):
        return list(dict.fromkeys(v))


class Sharing(Input):
    asset: str | None = None
    record: str | None = None
    version: str | None = None
    hours: int = Field(ge=1, le=720, default=24)


class RoleEdit(Input):
    role: Literal["user", "researcher", "archivist", "institution", "admin"]
    active: bool


class Selection(Input):
    items: list[str] = Field(min_length=1, max_length=200)


class Ask(Input):
    question: str = Field(default="", max_length=500)
