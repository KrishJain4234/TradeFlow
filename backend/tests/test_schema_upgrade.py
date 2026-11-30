import unittest

from sqlalchemy import create_engine, inspect, text

from app.core.db import ensure_algorithm_strategy_code_column


class SchemaUpgradeTests(unittest.TestCase):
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
