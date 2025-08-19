# github_tool.py
import os
import logging
import webbrowser
import threading
import requests
import time
import json
from http.server import HTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse, parse_qs
from dotenv import load_dotenv
import base64
from cryptography.fernet import Fernet
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC

# --- Configuration ---
logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)

# Load environment variables from .env file
load_dotenv()

GITHUB_CLIENT_ID = os.getenv("GITHUB_CLIENT_ID")
GITHUB_CLIENT_SECRET = os.getenv("GITHUB_CLIENT_SECRET")
REDIRECT_URI = "http://localhost:8080/callback"
AUTH_URL = "https://github.com/login/oauth/authorize"
TOKEN_URL = "https://github.com/login/oauth/access_token"
TOKEN_FILE = ".github_token.enc"
ENCRYPTION_PASSWORD = os.getenv("ENCRYPTION_PASSWORD", "default-super-secret-password-for-dev")

# --- Encryption Utilities ---
def _derive_key(password: str, salt: bytes) -> bytes:
    """Derives a cryptographic key from a password and salt."""
    kdf = PBKDF2HMAC(
        algorithm=hashes.SHA256(),
        length=32,
        salt=salt,
        iterations=100000,
    )
    return base64.urlsafe_b64encode(kdf.derive(password.encode()))

def _encrypt_token(data: dict, password: str) -> bytes:
    """Encrypts token data."""
    salt = os.urandom(16)
    key = _derive_key(password, salt)
    f = Fernet(key)
    encrypted_data = f.encrypt(json.dumps(data).encode())
    return salt + encrypted_data

def _decrypt_token(encrypted_data: bytes, password: str) -> dict:
    """Decrypts token data."""
    salt = encrypted_data[:16]
    token_data = encrypted_data[16:]
    key = _derive_key(password, salt)
    f = Fernet(key)
    decrypted_data = f.decrypt(token_data)
    return json.loads(decrypted_data.decode())

# --- GitHub Tool with Secure, Persistent, and Refreshable OAuth 2.0 Flow ---
class GitHubTool:
    """
    A secure tool for interacting with the GitHub API using OAuth 2.0.
    It handles persistent, encrypted token storage, automatic token refreshing,
    and dynamic scope verification.
    """
    def __init__(self):
        self._access_token = None
        self._refresh_token = None
        self._expires_at = 0
        self._granted_scopes = []
        self._token_event = threading.Event()
        
        if not GITHUB_CLIENT_ID or not GITHUB_CLIENT_SECRET:
            logger.error("FATAL: GITHUB_CLIENT_ID or GITHUB_CLIENT_SECRET not found.")
            raise ValueError("GitHub OAuth credentials are not set.")
        
        self._load_token()
    
    def _save_token(self):
        """Encrypts and saves the current token data to a file."""
        if not self._access_token:
            return
        
        token_data = {
            "access_token": self._access_token,
            "refresh_token": self._refresh_token,
            "expires_at": self._expires_at,
            "granted_scopes": self._granted_scopes
        }
        
        encrypted_token = _encrypt_token(token_data, ENCRYPTION_PASSWORD)
        with open(TOKEN_FILE, "wb") as f:
            f.write(encrypted_token)
        logger.info(f"Token securely saved to {TOKEN_FILE}")
    
    def _load_token(self):
        """Loads and decrypts token data from a file if it exists."""
        if not os.path.exists(TOKEN_FILE):
            logger.info("No saved token file found.")
            return
        
        try:
            with open(TOKEN_FILE, "rb") as f:
                encrypted_data = f.read()
            token_data = _decrypt_token(encrypted_data, ENCRYPTION_PASSWORD)
            self._access_token = token_data["access_token"]
            self._refresh_token = token_data.get("refresh_token")
            self._expires_at = token_data["expires_at"]
            self._granted_scopes = token_data.get("granted_scopes", [])
            logger.info(f"Secure token loaded from file. Granted scopes: {self._granted_scopes}")
        except Exception as e:
            logger.error(f"Failed to load or decrypt token file: {e}. A new authentication will be required.")
            if os.path.exists(TOKEN_FILE):
                os.remove(TOKEN_FILE)
    
    def _start_auth_server(self):
        """Starts a temporary local web server to handle the OAuth callback."""
        class OAuthCallbackHandler(BaseHTTPRequestHandler):
            def __init__(self, request, client_address, server, tool_instance):
                self.tool_instance = tool_instance
                super().__init__(request, client_address, server)
            
            def do_GET(self):
                parsed_path = urlparse(self.path)
                query_params = parse_qs(parsed_path.query)
                code = query_params.get('code', [None])[0]
                
                self.send_response(200)
                self.send_header("Content-type", "text/html")
                self.end_headers()
                
                if code:
                    self.wfile.write(b"<html><body><h1>Authentication Successful!</h1><p>You can close this window.</p></body></html>")
                    threading.Thread(target=self.tool_instance._exchange_code_for_token, args=(code,)).start()
                else:
                    self.wfile.write(b"<html><body><h1>Authentication Failed.</h1><p>Please try again.</p></body></html>")
                
                threading.Thread(target=self.server.shutdown).start()
        
        def handler_factory(request, client_address, server):
            return OAuthCallbackHandler(request, client_address, server, self)
        
        server = HTTPServer(('localhost', 8080), handler_factory)
        server.serve_forever()
    
    def _exchange_code_for_token(self, code: str):
        params = {
            "client_id": GITHUB_CLIENT_ID, 
            "client_secret": GITHUB_CLIENT_SECRET, 
            "code": code, 
            "redirect_uri": REDIRECT_URI
        }
        headers = {"Accept": "application/json"}
        
        try:
            response = requests.post(TOKEN_URL, params=params, headers=headers)
            response.raise_for_status()
            token_data = response.json()
            self._process_token_response(token_data)
            self._token_event.set()
        except requests.exceptions.RequestException as e:
            logger.error(f"Error exchanging code for token: {e}")
    
    def _refresh_access_token(self):
        """Uses the refresh token to get a new access token."""
        logger.info("Access token expired. Refreshing...")
        params = {
            "client_id": GITHUB_CLIENT_ID, 
            "client_secret": GITHUB_CLIENT_SECRET, 
            "grant_type": "refresh_token", 
            "refresh_token": self._refresh_token
        }
        headers = {"Accept": "application/json"}
        
        try:
            response = requests.post(TOKEN_URL, params=params, headers=headers)
            response.raise_for_status()
            token_data = response.json()
            self._process_token_response(token_data)
            logger.info("Access token successfully refreshed.")
        except requests.exceptions.RequestException as e:
            logger.error(f"Failed to refresh access token: {e}. Re-authentication is required.")
            self._access_token = None
            if os.path.exists(TOKEN_FILE):
                os.remove(TOKEN_FILE)
    
    def _process_token_response(self, token_data: dict):
        """Processes the token data from either a new auth or a refresh."""
        self._access_token = token_data["access_token"]
        self._granted_scopes = token_data.get("scope", "").split(',')
        
        if "refresh_token" in token_data:
            self._refresh_token = token_data["refresh_token"]
            self._expires_at = time.time() + (token_data.get("expires_in", 8 * 3600) - 300)
            logger.info(f"OAuth App with expiring tokens detected. Refresh token saved. Granted scopes: {self._granted_scopes}")
        else:
            self._refresh_token = None
            self._expires_at = time.time() + (365 * 24 * 3600)
            logger.warning(f"OAuth App is not configured for expiring tokens. Refresh token not available. The access token will be long-lived. Granted scopes: {self._granted_scopes}")
        
        self._save_token()
    
    def _re_authenticate(self):
        """Forces a full re-authentication flow."""
        logger.info("A full re-authentication is required.")
        self._access_token = None
        self._refresh_token = None
        
        if os.path.exists(TOKEN_FILE):
            os.remove(TOKEN_FILE)
        
        scopes = "repo read:user issues:write pull_requests:write"
        auth_request_url = f"{AUTH_URL}?client_id={GITHUB_CLIENT_ID}&redirect_uri={REDIRECT_URI}&scope={scopes}"
        
        print("\n" + "="*80)
        print("ACTION REQUIRED: Please open the following URL in your browser to authorize:")
        print(auth_request_url)
        print("="*80 + "\n")
        
        try:
            webbrowser.open(auth_request_url)
        except webbrowser.Error:
            logger.warning("Could not open web browser automatically.")
        
        server_thread = threading.Thread(target=self._start_auth_server)
        server_thread.daemon = True
        server_thread.start()
        
        token_received = self._token_event.wait(timeout=300)
        
        if not token_received:
            raise TimeoutError("GitHub authentication timed out.")
    
    def authenticate(self):
        """Initiates authentication if no valid token is present or if the current one has expired."""
        if self._access_token and time.time() < self._expires_at:
            logger.info("Already authenticated with a valid token.")
            return
        
        if self._refresh_token:
            self._refresh_access_token()
            if self._access_token: return
        
        self._re_authenticate()
    
    def _verify_scope(self, required_scope: str):
        """Checks if the required scope was granted by the user."""
        if required_scope not in self._granted_scopes and 'repo' not in self._granted_scopes:
            raise PermissionError(f"Action requires the '{required_scope}' permission, which was not granted. Granted scopes: {self._granted_scopes}")
    
    def _make_api_request(self, method, url, required_scope: str, **kwargs):
        """A centralized method for making authenticated API requests, with token and scope checks."""
        self.authenticate()
        
        if not self._access_token:
            raise PermissionError("Authentication failed.")
        
        self._verify_scope(required_scope)
        
        headers = {
            "Authorization": f"token {self._access_token}", 
            "Accept": "application/vnd.github.v3+json"
        }
        headers.update(kwargs.pop('headers', {}))
        
        try:
            response = requests.request(method, url, headers=headers, **kwargs)
            response.raise_for_status()
            
            if response.status_code in [201, 204]:
                return {"status": "success", "response": response.json() if response.content else {}}
            
            return response.json()
        except requests.exceptions.RequestException as e:
            logger.error(f"API request to {url} failed: {e}")
            error_details = e.response.json() if e.response else "No details"
            return {"error": str(e), "details": error_details}
    
    def read_repository_file(self, repo_name: str, file_path: str, ref: str = None) -> dict:
        url = f"https://api.github.com/repos/{repo_name}/contents/{file_path}"
        if ref:
            url += f"?ref={ref}"
        response = self._make_api_request("GET", url, required_scope="repo")
        if "content" in response:
            response['decoded_content'] = base64.b64decode(response['content']).decode('utf-8')
        return response
    
    def create_github_issue(self, repo_name: str, title: str, body: str) -> dict:
        url = f"https://api.github.com/repos/{repo_name}/issues"
        return self._make_api_request("POST", url, required_scope="issues:write", json={"title": title, "body": body})
    
    def create_pr_comment(self, repo_name: str, pr_number: int, comment: str) -> dict:
        url = f"https://api.github.com/repos/{repo_name}/issues/{pr_number}/comments"
        return self._make_api_request("POST", url, required_scope="pull_requests:write", json={"body": comment})
    
    def create_commit(self, repo_name: str, file_path: str, content: str, commit_message: str, branch: str) -> dict:
        """Creates a commit on a specific branch."""
        required_scope = "repo"
        
        # Get the SHA of the file on the specified branch
        file_info = self.read_repository_file(repo_name, file_path, ref=branch)
        if 'error' in file_info:
            logger.error(f"Could not read file info for {file_path} on branch {branch}")
            return file_info
        
        file_sha = file_info.get('sha')
        url = f"https://api.github.com/repos/{repo_name}/contents/{file_path}"
        content_encoded = base64.b64encode(content.encode('utf-8')).decode('utf-8')
        
        payload = {
            "message": commit_message,
            "content": content_encoded,
            "sha": file_sha,
            "branch": branch
        }
        
        return self._make_api_request("PUT", url, required_scope=required_scope, json=payload)
    
    def get_commit_details(self, repo_name: str, commit_sha: str) -> dict:
        url = f"https://api.github.com/repos/{repo_name}/commits/{commit_sha}"
        return self._make_api_request("GET", url, required_scope="repo")
    
    def revert_to_previous(self, repo_name: str, file_path: str, last_commit_sha: str) -> dict:
        commit_details = self.get_commit_details(repo_name, last_commit_sha)
        if 'error' in commit_details:
            logger.error("Could not get commit details to find parent.")
            return commit_details
        
        parents = commit_details.get("parents")
        if not parents:
            return {"error": "Cannot revert commit with no parents."}
        
        parent_sha = parents[0].get("sha")
        logger.info(f"Reading content of '{file_path}' from parent commit '{parent_sha[:7]}'")
        
        old_file_state = self.read_repository_file(repo_name, file_path, ref=parent_sha)
        if 'error' in old_file_state:
            logger.error("Could not read file content from parent commit.")
            return old_file_state
        
        old_content = old_file_state.get('decoded_content')
        revert_message = f"Revert change from commit {last_commit_sha[:7]}"
        logger.info(f"Creating new commit to revert to previous state.")
        
        return self.create_commit(repo_name, file_path, old_content, revert_message, branch="main") # Assumes main
    
    def get_branch_head_sha(self, repo_name: str, branch: str = "main") -> dict:
        """Gets the SHA of the head of a specific branch."""
        url = f"https://api.github.com/repos/{repo_name}/git/ref/heads/{branch}"
        return self._make_api_request("GET", url, required_scope="repo")
    
    def create_branch(self, repo_name: str, new_branch_name: str, base_sha: str) -> dict:
        """Creates a new branch from a base commit SHA."""
        url = f"https://api.github.com/repos/{repo_name}/git/refs"
        payload = {
            "ref": f"refs/heads/{new_branch_name}",
            "sha": base_sha
        }
        return self._make_api_request("POST", url, required_scope="repo", json=payload)
    
    def create_pull_request(self, repo_name: str, title: str, body: str, head_branch: str, base_branch: str = "main") -> dict:
        """Creates a new pull request."""
        url = f"https://api.github.com/repos/{repo_name}/pulls"
        payload = {
            "title": title,
            "body": body,
            "head": head_branch,
            "base": base_branch
        }
        return self._make_api_request("POST", url, required_scope="repo", json=payload)
    
    # --- MODIFICATION: Updated PR creation to include a commit ---
    def create_test_pull_request(self, repo_name: str, title: str, body: str, file_path: str, base_branch: str = "main") -> dict:
        """
        Creates a new branch, commits a test change to a file, and then creates a pull request.
        """
        # 1. Get base branch SHA
        head_sha_response = self.get_branch_head_sha(repo_name, base_branch)
        if 'error' in head_sha_response or 'object' not in head_sha_response:
            logger.error(f"Could not get head SHA for branch '{base_branch}'. Response: {head_sha_response}")
            return {"error": "Could not get base branch SHA.", "details": head_sha_response}
        
        base_sha = head_sha_response['object']['sha']
        
        # 2. Create a new branch
        new_branch_name = f"test-pr-{int(time.time())}"
        create_branch_response = self.create_branch(repo_name, new_branch_name, base_sha)
        if 'error' in create_branch_response:
            logger.error(f"Could not create new branch '{new_branch_name}'. Response: {create_branch_response}")
            return {"error": "Could not create new branch.", "details": create_branch_response}
        
        logger.info(f"Successfully created branch '{new_branch_name}'")
        
        # 3. Read the file content to make a change
        file_content_response = self.read_repository_file(repo_name, file_path, ref=new_branch_name)
        if 'error' in file_content_response:
            return {"error": f"Could not read file {file_path} to create a commit.", "details": file_content_response}
        
        original_content = file_content_response.get('decoded_content', '')
        
        # Make a trivial change for the commit
        new_content = original_content + f"\n# Test commit at {time.ctime()}"
        commit_message = f"Test commit for PR: {title}"
        
        # 4. Create the commit on the new branch
        commit_response = self.create_commit(repo_name, file_path, new_content, commit_message, branch=new_branch_name)
        if 'error' in commit_response:
            return {"error": "Failed to create a commit on the new branch.", "details": commit_response}
        
        logger.info(f"Successfully created commit on branch '{new_branch_name}'")
        
        # 5. Create the pull request
        return self.create_pull_request(repo_name, title, body, head_branch=new_branch_name, base_branch=base_branch)
