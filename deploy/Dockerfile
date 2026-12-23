FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 HOME=/tmp
WORKDIR /srv
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 && apt-get clean
COPY requirements-online.txt ./
RUN pip install --no-cache-dir -r requirements-online.txt
ARG WITH_COPT=0
RUN if [ "$WITH_COPT" = "1" ]; then pip install --no-cache-dir coptpy==8.0.7; fi
COPY app.py online.py mobile_models.py limits.py progress.py registry.py adapters.py knapsack.py highs_adapter.py linear.py methods.py copt_templates.py solvers.json examples.json ./
USER 10001:10001
EXPOSE 8787
CMD ["python","-m","uvicorn","online:create_app","--factory","--host","0.0.0.0","--port","8787","--workers","1","--no-access-log","--limit-concurrency","48"]
