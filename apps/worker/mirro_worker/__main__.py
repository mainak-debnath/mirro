import logging

from .config import Config
from .runner import run_forever

if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s worker: %(message)s")
    try:
        run_forever(Config.from_env())
    except KeyboardInterrupt:
        pass
