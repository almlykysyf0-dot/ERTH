"""Interactive server-operator tools. Requires access to the host and database."""

from argparse import ArgumentParser
from getpass import getpass

from sqlalchemy import delete, select

from .api import PWH
from .db import ROLES, Challenge, Db, Session, User, migrate
from .types_api import Login


def main():
    p = ArgumentParser()
    p.add_argument("command", choices=["init", "role", "reset", "demo"])
    p.add_argument("email", nargs="?")
    p.add_argument("--role", choices=list(ROLES)[1:], default="admin")
    args = p.parse_args()
    migrate()
    if args.command == "init":
        return
    with Db() as db:
        if args.command == "demo":
            from .api import PROD

            if PROD:
                raise SystemExit("Demo accounts are disabled in production.")
            import secrets

            email = "demo-" + secrets.token_hex(4) + "@example.test"
            pwd = secrets.token_urlsafe(18)
            db.add(User(name="ERTH Demo", email=email, password=PWH.hash(pwd), role="user"))
            db.commit()
            print(email, pwd)
            return
        if not args.email:
            raise SystemExit("Specify an email address.")
        u = db.scalar(select(User).where(User.email == args.email.lower()))
        if not u:
            raise SystemExit("Create the account in the web app first.")
        if args.command == "role":
            print(u.email, "->", args.role)
            if input("Change permissions? Type YES to continue: ") != "YES":
                return
            u.role = args.role
        if args.command == "reset":
            password = getpass("New password: ")
            if password != getpass("Repeat password: "):
                raise SystemExit("Mismatch")
            data = Login(email=u.email, password=password)
            u.password = PWH.hash(data.password)
        db.execute(delete(Challenge).where(Challenge.owner == u.id))
        db.execute(delete(Session).where(Session.owner == u.id))
        db.commit()


if __name__ == "__main__":
    main()
