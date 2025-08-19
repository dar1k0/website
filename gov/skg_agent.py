# skg_agent.py
import os
import logging
from dotenv import load_dotenv
from langchain_openai import ChatOpenAI
from langchain_neo4j import Neo4jGraph
from langchain_core.prompts import ChatPromptTemplate
import json

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)

load_dotenv()

OPENROUTER_API_KEY = os.getenv("OPENROUTER_API_KEY")
if not OPENROUTER_API_KEY:
    raise ValueError("OPENROUTER_API_KEY is required. Set it in .env file.")

OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1"
OPENROUTER_MODEL_NAME = "google/gemma-3-27b-it:free"

NEO4J_URI = os.getenv("NEO4J_URI", "bolt://localhost:7687")
NEO4J_USER = os.getenv("NEO4J_USER", "neo4j")
NEO4J_PASSWORD = os.getenv("NEO4J_PASSWORD", "password")


class SKGAgent:
    def __init__(self):
        logger.info("Initializing SKG Worker...")
        self.llm = ChatOpenAI(
            model=OPENROUTER_MODEL_NAME,
            openai_api_key=OPENROUTER_API_KEY,
            openai_api_base=OPENROUTER_BASE_URL,
            default_headers={"HTTP-Referer": "http://localhost:3000", "X-Title": "SKG Worker"},
            timeout=30,
        )
        logger.info("LLM loaded for SKG Worker: %s", OPENROUTER_MODEL_NAME)

        try:
            self.graph = Neo4jGraph(url=NEO4J_URI, username=NEO4J_USER, password=NEO4J_PASSWORD)
            self.schema_str = self._fetch_apoc_schema()
            logger.info("Neo4j connection successful and APOC schema fetched.")
        except Exception as e:
            logger.error("FATAL: Could not connect to Neo4j or run APOC. Error: %s", e)
            raise ConnectionError(f"Failed to connect to Neo4j or execute APOC call: {e}")

        cypher_prompt = ChatPromptTemplate.from_messages([
            ("system", """You are an expert Cypher query translator for a Semantic Knowledge Graph (SKG).
Your task is to convert natural language questions into correct, read-only Cypher queries.
Schema context (from CALL apoc.meta.schema()):
{schema}

Guidelines:
- Use only the nodes, relationships, and properties defined above.
- Do NOT use any write operations (CREATE, SET, MERGE, DELETE, REMOVE).
- Use only MATCH, OPTIONAL MATCH, RETURN, WHERE, WITH, ORDER BY, LIMIT.
- When matching relationships, always use proper direction if implied.
- For pattern matching on user journeys, session recordings, UI elements, use appropriate labels like UserJourneyPattern, SessionRecording, UIElement, etc.
- Return meaningful results; avoid returning raw internal IDs unless asked.

🔑 IMPORTANT:
- NEVER use `type(node)` — `type()` is for relationships only.
- To get a node's label, use `head(labels(node))` or `labels(node)`.
- If the question is about source code files, look for nodes labeled `File`, `SourceFile`, or similar.
  Example: MATCH (f:File) RETURN count(f) AS file_count, collect(f.path) AS paths
- If the question is about user behavior, use `UserJourneyPattern`, `SessionRecording`, or `InteractionEvent`.
- Never invent node labels. If unsure, return the most relevant existing label from the schema.

Respond with ONLY the Cypher query. No explanations, no markdown, no extra text."""),
            ("user", "{question}")
        ])
        self.cypher_generation_chain = cypher_prompt | self.llm
        logger.info("SKG Worker module is ready.")

    def _fetch_apoc_schema(self) -> str:
        logger.info("Fetching schema using APOC...")
        try:
            result = self.graph.query("""
                CALL apoc.meta.schema()
                YIELD value
                RETURN value
            """)
            schema_dict = {}
            for record in result:
                schema_dict.update(record['value'])
            schema_str = json.dumps(schema_dict, indent=2)
            logger.debug("Fetched APOC schema:\n%s", schema_str)
            return schema_str
        except Exception as e:
            logger.error("Failed to execute APOC schema call. Is APOC installed? Error: %s", e)
            raise RuntimeError(f"Unable to fetch schema via APOC. Ensure APOC is installed: {e}")

    def generate_cypher(self, question: str) -> str:
        logger.info("SKG Worker generating Cypher for: '%s'", question)
        try:
            response = self.cypher_generation_chain.invoke({
                "schema": self.schema_str,
                "question": question
            })
            generated_query = response.content.strip().strip('`').strip()
            if generated_query.startswith("cypher"):
                generated_query = generated_query[len("cypher"):].strip().strip('`').strip()
            logger.info("SKG Worker generated Cypher: %s", generated_query)
            return generated_query
        except Exception as e:
            logger.error("Error during Cypher generation: %s", e)
            return f"Error: Could not generate Cypher query. {e}"

    def execute_cypher(self, query: str) -> str:
        logger.info("SKG Worker executing Cypher: %s", query)
        try:
            result = self.graph.query(query)
            return str(result)
        except Exception as e:
            logger.error("Error during SKG query execution: %s", e)
            return f"Error executing query: {e}"
