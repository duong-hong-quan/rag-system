"""Who may read or continue a conversation."""

from ragapp.core.security import CallerIdentity
from ragapp.modules.conversations.models import Conversation

SIMULATION_USERS = {"demo-user", "demo-admin", "admin", "u1", "u2", "u3", "u4"}


def can_access_conversation(conversation: Conversation, caller: CallerIdentity) -> bool:
    """The owner, the built-in admin, or one simulation user viewing another's."""
    if conversation.user_id == caller.user_id or caller.user_id in ("admin", "demo-admin"):
        return True
    return caller.user_id in SIMULATION_USERS and conversation.user_id in SIMULATION_USERS
