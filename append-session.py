import json
import argparse
import os
from neo4j import GraphDatabase
from neo4j.exceptions import ServiceUnavailable

class Neo4jAppender:
    """
    Handles connecting to Neo4j and appending a single session node to the SKG.
    """

    def __init__(self, uri, user, password):
        """
        Initializes the Neo4j driver.
        """
        try:
            self._driver = GraphDatabase.driver(uri, auth=(user, password), encrypted=False)
            self._driver.verify_connectivity()
            print("Python script connected to Neo4j successfully.")
        except ServiceUnavailable as e:
            print(f"Python script failed to connect to Neo4j: {e}")
            self._driver = None
        except Exception as e:
            print(f"An unexpected error occurred in Python script: {e}")
            self._driver = None

    def close(self):
        """Closes the database connection."""
        if self._driver is not None:
            self._driver.close()
            print("Python script closed Neo4j connection.")

    def append_single_session(self, file_path):
        """
        Loads a single session's data from a JSON file and appends it to the SKG.
        
        Args:
            file_path (str): The full path to the session JSON file.
        """
        if not self._driver:
            print("Cannot append session, no active database connection.")
            return

        if not os.path.exists(file_path):
            print(f"Error: File '{file_path}' not found.")
            return
            
        print(f"Appending session from: {os.path.basename(file_path)}")

        with self._driver.session() as session:
            try:
                with open(file_path, 'r') as f:
                    data = json.load(f)
                    # Use the raw session data, assuming one session per file
                    session_details = data[0] if isinstance(data, list) else data
                    session.execute_write(self._create_session_node_and_relationship, session_details)
                    print(f"Successfully appended session {session_details.get('sessionID')} to the graph.")
            except json.JSONDecodeError:
                print(f"Warning: Could not decode JSON from file: {file_path}")
            except Exception as e:
                print(f"An error occurred while processing {file_path}: {e}")

    @staticmethod
    def _create_session_node_and_relationship(tx, session_details):
        """
        Creates/updates a SessionRecording node and connects it to the main 'Session' DataEntity node in the SKG.
        """
        session_id = session_details.get("sessionID")
        if not session_id:
            print("Skipping session with no sessionID.")
            return
        
        node_properties = {}
        for key, value in session_details.items():
            if isinstance(value, (list, dict)):
                node_properties[key] = json.dumps(value) # Serialize complex types
            else:
                node_properties[key] = value

        # This query finds the existing 'Session' node in your SKG
        # and then creates/updates the specific SessionRecording node,
        # ensuring a relationship between them.
        query = (
            "MATCH (skg_session:DataEntity {id: 'Session'}) "
            "MERGE (rec:SessionRecording {sessionID: $props.sessionID}) "
            "ON CREATE SET rec = $props "
            "ON MATCH SET rec += $props "
            "MERGE (skg_session)-[:HAS_SESSION]->(rec)"
        )
        tx.run(query, props=node_properties)

if __name__ == "__main__":
    # Expects a single argument: the file path of the session to import.
    parser = argparse.ArgumentParser(description="Append a single session JSON file to the Neo4j SKG.")
    parser.add_argument('file_path', type=str, help="The full path to the session .json file to append.")
    args = parser.parse_args()

    # --- Configuration (ensure this matches your setup) ---
    NEO4J_URI = "bolt://localhost:7687"
    NEO4J_USER = "neo4j"
    # This password should match the one in your docker-compose.yml for the 'neo4j-old' service.
    NEO4J_PASSWORD = "letsgraph123" 

    # --- Execution ---
    if args.file_path:
        appender = Neo4jAppender(NEO4J_URI, NEO4J_USER, NEO4J_PASSWORD)
        if appender._driver:
            appender.append_single_session(args.file_path)
            appender.close()
