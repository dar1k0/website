# tools.py
import re
import json
import logging
import requests
from langchain_core.tools import tool

logger = logging.getLogger(__name__)


class ToolProvider:
    """Provides all tools for the governance agent."""
    def __init__(self, github_tool, skg_agent, governance_agent):
        self.github_tool = github_tool
        self.skg_agent = skg_agent
        self.governance_agent = governance_agent

    def get_all_tools(self):
        return [
            self._make_execute_github_query(),
            self._make_create_github_issue(),
            self._make_create_github_pr(),
            self._make_revert_commit(),
            self._make_query_skg_graph(),
        ]

    def _make_execute_github_query(self):
        @tool
        def execute_github_query(query: str) -> str:
            """
            Use this tool for ANY task involving:
            - Reading file contents
            - Getting commit details
            - Pull requests, branches, or repository metadata
            - Any operation on the GitHub repository

            Example: 'read the file main.py'
            Example: 'get commit details of abc123'
            """
            task_id = getattr(self.governance_agent.thread_local, 'task_id', None)
            file_path_match = re.search(r"[\w\.\/]+\.[\w]+", query.lower())
            if file_path_match:
                file_path = file_path_match.group(0)
                task_desc = f"Read the file '{file_path}' from the repository."
                return str(self.governance_agent.execute_github_task(
                    task_desc,
                    self.github_tool.read_repository_file,
                    task_id,
                    repo_name=self.governance_agent.GITHUB_REPO,
                    file_path=file_path
                ))

            # Check for commit details
            sha_match = re.search(r"commit\s+([a-f0-9]{7,40})", query.strip(), re.IGNORECASE)
            if sha_match:
                commit_sha = sha_match.group(1)
                task_desc = f"Get details for commit {commit_sha[:7]}"
                return str(self.governance_agent.execute_github_task(
                    task_desc,
                    self.github_tool.get_commit_details,
                    task_id,
                    repo_name=self.governance_agent.GITHUB_REPO,
                    commit_sha=commit_sha
                ))

            return "This GitHub operation is not yet implemented or the query format was not understood."
        return execute_github_query

    def _make_create_github_issue(self):
        @tool
        def create_github_issue(query: str) -> str:
            """
            Create a GitHub issue with a title and an optional body.
            Examples:
            - 'create issue: "Bug in login"'
            - 'issue: "Server crash" | "Need to fix memory leak"'
            """
            task_id = getattr(self.governance_agent.thread_local, 'task_id', None)
            pattern = r"(?:issue|create issue)[:\"]?\s*['\"](.+?)['\"][^\w\"']*(?:[\|]\s*['\"](.+?)['\"])?"
            match = re.search(pattern, query.strip(), re.IGNORECASE)
            if not match:
                return (
                    "Error: Could not parse issue title. "
                    "Use format: 'issue: \"Title\"' or 'issue: \"Title\" | \"Description\"'"
                )
            title = match.group(1).strip()
            body = match.group(2).strip() if match.group(2) else "Created by AI agent."
            task_desc = f"Create GitHub issue: '{title}'"
            return str(self.governance_agent.execute_github_task(
                task_desc,
                self.github_tool.create_github_issue,
                task_id,
                repo_name=self.governance_agent.GITHUB_REPO,
                title=title,
                body=body
            ))
        return create_github_issue

    def _make_create_github_pr(self):
        @tool
        def create_github_pr(query: str) -> str:
            """
            Use this tool to create a new pull request (PR) in the GitHub repository.
            The input should be the user's original request, including the file name.
            Example: 'create a test PR on test_code.py'
            """
            task_id = getattr(self.governance_agent.thread_local, 'task_id', None)
            file_path_match = re.search(r"on ([\w\.\/]+\.[\w]+)", query.strip())
            if not file_path_match:
                return ("Error: Could not find a valid file path in your request. "
                        "Please use the format: 'create a test PR on filename.py'")
            file_path = file_path_match.group(1)
            title = f"Test PR for {file_path}"
            body = f"This is a test pull request for the file: {file_path}."
            task_desc = f"Create a new GitHub PR titled: '{title}'"
            try:
                result = self.governance_agent.execute_github_task(
                    task_desc,
                    self.github_tool.create_test_pull_request,
                    task_id,
                    repo_name=self.governance_agent.GITHUB_REPO,
                    title=title,
                    body=body,
                    file_path=file_path
                )
                return str(result)
            except Exception as e:
                return f"Error creating PR: {str(e)}"
        return create_github_pr

    def _make_revert_commit(self):
        @tool
        def revert_commit(query: str) -> str:
            """
            Use this tool to revert changes to a file or a specific commit.
            Supports:
            - 'revert commit abc123xyz'
            - 'revert <filename>.py to its previous commit'
            """
            task_id = getattr(self.governance_agent.thread_local, 'task_id', None)
            repo_name = self.governance_agent.GITHUB_REPO

            # Case 1: Revert by commit SHA
            sha_match = re.search(r"revert\s+commit\s+([a-f0-9]{7,40})", query.strip(), re.IGNORECASE)
            if sha_match:
                commit_sha = sha_match.group(1)
                commit_details = self.github_tool.get_commit_details(repo_name, commit_sha)
                if 'error' in commit_details or 'files' not in commit_details:
                    return f"Error: Could not retrieve details for commit {commit_sha}."
                files_changed = commit_details['files']
                if not files_changed:
                    return f"Commit {commit_sha} did not contain any file changes to revert."
                file_to_revert = files_changed[0]['filename']
                task_desc = f"Revert changes to '{file_to_revert}' from commit {commit_sha[:7]}"
                return str(self.governance_agent.execute_github_task(
                    task_desc,
                    self.github_tool.revert_to_previous,
                    task_id,
                    repo_name=repo_name,
                    file_path=file_to_revert,
                    last_commit_sha=commit_sha
                ))

            # Case 2: Revert file to previous commit
            file_match = re.search(r"revert\s+([^\s]+\.py)\s+to\s+its\s+previous\s+commit", query.strip(), re.IGNORECASE)
            if file_match:
                file_path = file_match.group(1)
                logger.info(f"Fetching commit history for file: {file_path}")
                url = f"https://api.github.com/repos/{repo_name}/commits"
                params = {"path": file_path, "per_page": 1}
                headers = {
                    "Authorization": f"token {self.github_tool._access_token}",
                    "Accept": "application/vnd.github.v3+json"
                }
                try:
                    response = requests.get(url, headers=headers, params=params)
                    response.raise_for_status()
                    commits = response.json()
                    if not commits:
                        return f"Error: Could not find any commits for file '{file_path}'."
                    latest_commit_sha = commits[0]['sha']
                    logger.info(f"Latest commit for {file_path}: {latest_commit_sha}")
                    task_desc = f"Revert file '{file_path}' to state before commit {latest_commit_sha[:7]}"
                    return str(self.governance_agent.execute_github_task(
                        task_desc,
                        self.github_tool.revert_to_previous,
                        task_id,
                        repo_name=repo_name,
                        file_path=file_path,
                        last_commit_sha=latest_commit_sha
                    ))
                except requests.exceptions.RequestException as e:
                    return f"Error: Failed to fetch commit history for '{file_path}'. {str(e)}"
            return "Error: Could not parse the revert request. Use 'revert commit <SHA>' or 'revert <filename>.py to its previous commit'."
        return revert_commit

    def _make_query_skg_graph(self):
        def _validate_cypher_query(query: str) -> (bool, str):
            # Layer 1: Block write operations
            forbidden_keywords = ['CREATE', 'SET', 'MERGE', 'DELETE', 'REMOVE', 'DROP']
            if any(keyword in query.upper() for keyword in forbidden_keywords):
                msg = f"Validation failed: Query contains a forbidden write operation: {query}"
                logger.warning(msg)
                return False, msg

            # Layer 2: Schema Validation
            schema_str = self.skg_agent.schema_str
            valid_labels = set()
            valid_rels = set()

            try:
                schema_data = json.loads(schema_str)

                if not isinstance(schema_data, dict):
                    logger.warning("Parsed schema is not a dictionary. Skipping label/relationship validation.")
                else:
                    # Extract valid node labels
                    valid_labels = set(key for key in schema_data.keys() if isinstance(key, str))

                    # Extract valid relationship types
                    for label, label_info in schema_data.items():
                        if not isinstance(label_info, dict):
                            continue
                        relationships = label_info.get("relationships", [])
                        if not isinstance(relationships, list):
                            continue
                        for rel_info in relationships:
                            if isinstance(rel_info, dict):
                                rel_type = rel_info.get("type")
                                if rel_type and isinstance(rel_type, str):
                                    valid_rels.add(rel_type)
                            else:
                                logger.debug(f"Skipping non-dict relationship info: {rel_info}")

            except (json.JSONDecodeError, TypeError) as e:
                logger.error("Failed to parse JSON schema string. Error: %s", e)
                valid_labels, valid_rels = set(), set()
            except Exception as e:
                logger.error("Unexpected error during schema validation setup: %s", e)
                valid_labels, valid_rels = set(), set()

            # Extract labels and rels from query
            node_labels_in_query = re.findall(r':(\w+)', query)
            rel_types_in_query = re.findall(r'\[:(\w+)\]', query)

            # Validate labels
            for label in node_labels_in_query:
                if valid_labels and label not in valid_labels:
                    msg = f"Validation failed: Invalid node label ':{label}'. Allowed: {sorted(valid_labels)}"
                    logger.warning(msg)
                    return False, msg

            # Validate relationships
            for rel in rel_types_in_query:
                if valid_rels and rel not in valid_rels:
                    msg = f"Validation failed: Invalid relationship type ':{rel}'. Allowed: {sorted(valid_rels)}"
                    logger.warning(msg)
                    return False, msg

            # Layer 3: Syntax Check
            try:
                self.skg_agent.graph.query(f"EXPLAIN {query}")
            except Exception as e:
                msg = f"Validation failed: Query syntax error. DB Error: {e}"
                logger.warning(msg)
                return False, msg

            # Optional: Warn about string literals
            if re.search(r"['\"]", query):
                logger.debug("Query contains string literals. Ensure they are properly handled.")

            return True, "Query passed all validation checks."

        @tool
        def query_skg_graph(natural_language_query: str) -> str:
            """
            Use this tool EXCLUSIVELY for questions that explicitly mention:
            - 'skg', 'semantic knowledge graph', or 'graph'
            - 'query the graph', 'analyze the graph', 'show relationships'
            - 'user journey', 'session recording', 'UI element', 'behavior pattern'

            Example: 'query the skg for all user journey patterns'
            Example: 'show me the relationships involving File nodes'

            Do NOT use this for file contents, commits, or general repo operations.
            """
            logger.info("\n> Supervisor Tool: query_skg_graph received task: '%s'", natural_language_query)
            generated_query = self.skg_agent.generate_cypher(natural_language_query)
            if generated_query.startswith("Error:"):
                return generated_query

            logger.info("\n> Supervisor received generated query for validation: %s", generated_query)
            is_safe, message = _validate_cypher_query(generated_query)
            if not is_safe:
                return f"Error: {message}"

            logger.info(message)
            logger.info("\n> Supervisor delegating validated query for execution: %s", generated_query)
            try:
                result = self.skg_agent.execute_cypher(generated_query)
                return result
            except Exception as e:
                logger.error("Error during SKG query execution: %s", e)
                return f"Error executing query: {e}"

        return query_skg_graph