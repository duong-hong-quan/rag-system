from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.core.db import get_session
from ragapp.core.security import CallerIdentity, resolve_caller_identity
from ragapp.modules.query_pipeline.pipeline import QueryPipeline
from ragapp.orchestration.factory import build_query_pipeline

DbSession = Annotated[AsyncSession, Depends(get_session)]
Caller = Annotated[CallerIdentity, Depends(resolve_caller_identity)]


async def get_query_pipeline(session: DbSession) -> AsyncIterator[QueryPipeline]:
    yield build_query_pipeline(session)


QueryPipelineDep = Annotated[QueryPipeline, Depends(get_query_pipeline)]
