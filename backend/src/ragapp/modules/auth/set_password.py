"""Sets the password of a local account.

    python -m ragapp.modules.auth.set_password superadmin

The password is read from an interactive prompt, so it stays out of shell history and logs."""

import asyncio
import getpass
import sys

from ragapp.core.db import session_scope
from ragapp.modules.auth.repository import UserRepository
from ragapp.modules.auth.security import hash_password

MIN_LENGTH = 12


async def set_password(username: str, password: str) -> bool:
    """Returns False when no account has that username or email."""
    if len(password) < MIN_LENGTH:
        raise ValueError(f"password must be at least {MIN_LENGTH} characters")
    async with session_scope() as session:
        repo = UserRepository(session)
        user = await repo.get_by_username_or_email(username)
        if user is None:
            return False
        user.password_hash = hash_password(password)
        await repo.update(user)
        await session.commit()
        return True


def main() -> int:
    if len(sys.argv) != 2:
        print(__doc__)
        return 2
    password = getpass.getpass("New password: ")
    if password != getpass.getpass("Repeat: "):
        print("Passwords differ.")
        return 1
    try:
        found = asyncio.run(set_password(sys.argv[1], password))
    except ValueError as exc:
        print(exc)
        return 1
    print("Password updated." if found else "No such account.")
    return 0 if found else 1


if __name__ == "__main__":
    sys.exit(main())
