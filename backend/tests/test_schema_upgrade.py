import unittest

from sqlalchemy import create_engine, inspect, text

from app.core.db import ensure_algorithm_strategy_code_column, normalize_database_url


class SchemaUpgradeTests(unittest.TestCase):
    def test_postgresql_urls_use_installed_psycopg2_driver(self):
        expected = "postgresql+psycopg2://tradeflow:password@postgres:5432/tradeflow?sslmode=require"
        urls = (
            "postgres://tradeflow:password@postgres:5432/tradeflow?sslmode=require",
            "postgresql://tradeflow:password@postgres:5432/tradeflow?sslmode=require",
            "postgresql+psycopg://tradeflow:password@postgres:5432/tradeflow?sslmode=require",
        )

        for url in urls:
            with self.subTest(url=url.split("://", 1)[0]):
                normalized = normalize_database_url(url)
                self.assertEqual(normalized, expected)
                engine = create_engine(normalized)
                try:
                    self.assertEqual(engine.dialect.driver, "psycopg2")
                finally:
                    engine.dispose()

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
