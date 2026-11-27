import subprocess

import requests
from flask import Flask, request

app = Flask(__name__)


@app.route("/run", methods=["POST"])
def run():
    name = request.json["name"]
    subprocess.run(f"echo {name}", shell=True)
    try:
        requests.get("https://api.example.com/status")
    except Exception:
        pass
    return "ok"
