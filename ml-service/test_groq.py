import os
from dotenv import load_dotenv, dotenv_values
from groq import Groq

# Read .env directly
env_file = ".env"
env_values = dotenv_values(env_file)

file_key = env_values.get("GROQ_API_KEY")

print("================================")
print("GROQ KEY DIAGNOSTIC")
print("================================")

print("Key exists in .env:", bool(file_key))
print("Key prefix:", file_key[:4] if file_key else None)
print("Key length:", len(file_key) if file_key else 0)

# IMPORTANT:
# Force .env value to override Windows environment variable
load_dotenv(override=True)

key = os.getenv("GROQ_API_KEY")

print("Key used by Python:", bool(key))
print("Key used prefix:", key[:4] if key else None)
print("Key used length:", len(key) if key else 0)

if not key:
    raise RuntimeError("GROQ_API_KEY not found")

print("\nTesting Groq authentication...")

client = Groq(api_key=key)

models = client.models.list()

print("================================")
print("✅ GROQ AUTHENTICATION SUCCESS")
print("Models available:", len(models.data))
print("================================")