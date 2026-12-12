"""Return the approved articles in a deployed Pages state for browser checks."""
import json
from pathlib import Path
import sys

client_dir = Path(__file__).resolve().parents[1] / "publication-client"
sys.path.insert(0, str(client_dir))
from client import key
from signed_feed import verify_envelope

if __name__ == "__main__":
    envelope = json.load(sys.stdin)["signed_publication"]
    minimum = json.loads((client_dir / "bootstrap.json").read_text())["minimum_generation"]
    # This is the signature of a retained deployment; promotion checks expiry separately.
    projection = verify_envelope(
        envelope, key(client_dir / "public-key.txt"),
        now=envelope["payload"]["issued_at"], minimum_generation=minimum,
    )
    json.dump(projection["articles"], sys.stdout)
