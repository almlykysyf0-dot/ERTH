from alembic import context

from server.db import Base, engine

with engine.connect() as conn:
    context.configure(
        connection=conn,
        target_metadata=Base.metadata,
        compare_type=True,
        render_as_batch=engine.dialect.name == "sqlite",
    )
    with context.begin_transaction():
        context.run_migrations()
