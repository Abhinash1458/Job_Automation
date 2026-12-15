"""The skills a job posting names, split by whether the CV names them too.

Deterministic: a fixed list of tools and methods, looked up in the posting and in
the user's CV. It only says what each text mentions, never how good the fit is.
"""
from __future__ import annotations

import re

# Shown name -> pattern. (?-i:…) marks words that mean something else in lower case.
_SKILLS = {
    "Python": r"python", "Java": r"java", "JavaScript": r"javascript", "TypeScript": r"typescript",
    "Go": r"golang|(?-i:Go)(?=\s*[,/)]|\s+(?:or|and)\s+(?:Java|Rust|Python|C\+\+))", "Rust": r"(?-i:Rust)",
    "Scala": r"scala", "C++": r"c\+\+", "SQL": r"sql|postgresql|mysql",
    "LLMs": r"llms?|large language models?", "RAG": r"rag|retrieval[- ]augmented(?: generation)?",
    "Generative AI": r"gen(?:erative)?[- ]?ai", "AI agents": r"agentic(?: ai)?|ai agents?|multi-?agents?|llm agents?",
    "Prompt engineering": r"prompt (?:engineering|design)", "Fine-tuning": r"fine[- ]?tun(?:e|ed|ing)|lora|qlora",
    "MCP": r"model context protocol|(?-i:MCP)", "LangChain": r"lang ?chain", "LangGraph": r"lang ?graph",
    "LlamaIndex": r"llama ?index", "CrewAI": r"crew ?ai", "AutoGen": r"(?-i:AutoGen)", "Hugging Face": r"hugging ?face",
    "OpenAI": r"openai|gpt-?[345]\w*", "Claude": r"(?-i:Claude)|anthropic", "Gemini": r"(?-i:Gemini)",
    "Vector databases": r"vector (?:databases?|dbs?|stores?|search)|pinecone|weaviate|faiss|chroma(?:db)?|milvus|qdrant|pgvector",
    "Embeddings": r"embeddings?", "Semantic search": r"semantic search",
    "Machine learning": r"machine learning|(?-i:ML)", "Deep learning": r"deep learning|neural networks?",
    "NLP": r"nlp|natural language processing", "Computer vision": r"computer vision|opencv",
    "Recommender systems": r"recommend(?:er|ation) (?:systems?|engines?|models?)",
    "Reinforcement learning": r"reinforcement learning", "Statistics": r"statistics|statistical",
    "A/B testing": r"a/b test(?:s|ing)?", "PyTorch": r"pytorch", "TensorFlow": r"tensorflow|keras",
    "scikit-learn": r"scikit[- ]?learn|sklearn", "XGBoost": r"xgboost|lightgbm", "Pandas": r"pandas|numpy",
    "MLOps": r"ml ?ops|llm ?ops", "MLflow": r"mlflow", "Kubeflow": r"kubeflow",
    "LLM evaluation": r"(?:llm|model|agent|rag) evaluations?|evals",
    "Spark": r"pyspark|apache spark|(?-i:Spark)", "Kafka": r"kafka", "Airflow": r"airflow",
    "Databricks": r"databricks", "Snowflake": r"(?-i:Snowflake)", "BigQuery": r"bigquery", "dbt": r"dbt",
    "Data pipelines": r"data pipelines?|etl|elt", "Feature stores": r"feature stores?",
    "AWS": r"aws|amazon web services|sagemaker|bedrock", "Azure": r"azure", "Google Cloud": r"gcp|google cloud|vertex ai",
    "Docker": r"docker", "Kubernetes": r"kubernetes|k8s", "Terraform": r"terraform",
    "CI/CD": r"ci\s?/\s?cd|cicd|jenkins|github actions", "Linux": r"linux", "Git": r"git|github|gitlab",
    "Observability": r"observability|prometheus|grafana", "FastAPI": r"fastapi", "Flask": r"(?-i:Flask)", "Django": r"django",
    "REST APIs": r"rest(?:ful)? apis?|rest(?:ful)? services?", "GraphQL": r"graphql", "gRPC": r"grpc",
    "Microservices": r"micro-?services?", "Distributed systems": r"distributed systems?", "System design": r"system design",
    "React": r"(?-i:React)|react\.?js", "Node.js": r"node\.?js", "Streamlit": r"streamlit",
    "MongoDB": r"mongo(?:db)?", "Redis": r"redis", "Elasticsearch": r"elastic ?search|opensearch", "Neo4j": r"neo4j|knowledge graphs?",
    "Tableau": r"tableau", "Power BI": r"power ?bi", "Agile": r"(?-i:Agile)|scrum",
}
_FIND = {name: re.compile(rf"(?<![\w+#])(?:{p})(?![\w+#])", re.I) for name, p in _SKILLS.items()}

def skills(posting: str, cv: str) -> tuple[list[str], list[str]]:
    """(named in both, named only in the posting), in the order the posting names them."""
    found = sorted((m.start(), name) for name, rx in _FIND.items() if (m := rx.search(posting)))
    both = [n for _, n in found if _FIND[n].search(cv)]
    return both, [n for _, n in found if n not in both]
