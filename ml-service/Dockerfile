FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1

WORKDIR /app
COPY requirements.txt .
RUN python -m pip install --no-cache-dir --upgrade pip \
    && python -m pip install --no-cache-dir -r requirements.txt
COPY stockwise_ml ./stockwise_ml

RUN groupadd --gid 10001 stockwise \
    && useradd --uid 10001 --gid stockwise --create-home --no-log-init stockwise
USER stockwise

EXPOSE 8000
CMD ["uvicorn", "stockwise_ml.api:app", "--host", "0.0.0.0", "--port", "8000"]
