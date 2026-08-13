from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.core.security import CallerIdentity, resolve_caller_identity
from ragapp.orchestration.factory import build_query_pipeline
from ragapp.orchestration.query_pipeline import QueryPipeline
from ragapp.persistence.db import get_session

DbSession = Annotated[AsyncSession, Depends(get_session)]
Caller = Annotated[CallerIdentity, Depends(resolve_caller_identity)]


async def get_query_pipeline(session: DbSession) -> AsyncIterator[QueryPipeline]:
    yield build_query_pipeline(session)


QueryPipelineDep = Annotated[QueryPipeline, Depends(get_query_pipeline)]
