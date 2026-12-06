"""Encryption of stored secrets (connector API keys, app logins) with CONNECTOR_SECRET (.env)."""

import os

from cryptography.fernet import Fernet, InvalidToken


def _fernet() -> Fernet:
    """Raises ValueError when CONNECTOR_SECRET is missing or not a Fernet key."""
    return Fernet(os.getenv("CONNECTOR_SECRET", "").strip())


def check():
    """At startup: without a valid CONNECTOR_SECRET no secret can be stored or read."""
    try:
        _fernet()
    except ValueError:
        raise SystemExit("CONNECTOR_SECRET is missing or invalid, see .env.example") from None


def encrypt(value: str) -> bytes:
    return _fernet().encrypt(value.encode())


def decrypt(token: bytes, what: str) -> str:
    """what: named in the error when CONNECTOR_SECRET changed since it was stored."""
    try:
        return _fernet().decrypt(token).decode()
    except InvalidToken:
        raise ValueError(f"{what} can't be read: enter it again") from None
