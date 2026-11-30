import unittest

from sqlalchemy import create_engine, inspect, text

from app.core.db import ensure_algorithm_strategy_code_column, normalize_database_url


class SchemaUpgradeTests(unittest.TestCase):
    def test_database_url_normalization_uses_installed_psycopg2_driver(self):
        for url in (
            "postgres://user:pass@db.example/tradeflow",
            "postgresql://user:pass@db.example/tradeflow",
            "postgresql+psycopg://user:pass@db.example/tradeflow",
        ):
            self.assertEqual(
                normalize_database_url(url),
                "postgresql+psycopg2://user:pass@db.example/tradeflow",
            )

        self.assertEqual(
            normalize_database_url("postgresql+psycopg2://user:pass@db.example/tradeflow"),
            "postgresql+psycopg2://user:pass@db.example/tradeflow",
        )

    def test_existing_algorithms_table_gets_strategy_code_idempotently(self):
        engine = create_engine("sqlite://")
        try:
            with engine.begin() as connection:
                connection.execute(text("CREATE TABLE algorithms (id TEXT PRIMARY KEY)"))

            ensure_algorithm_strategy_code_column(engine)
            ensure_algorithm_strategy_code_column(engine)

            columns = {column["name"]: column for column in inspect(engine).get_columns("algorithms")}
            self.assertIn("strategy_code", columns)
            self.assertTrue(columns["strategy_code"]["nullable"])
        finally:
            engine.dispose()


if __name__ == "__main__":
    unittest.main()
