"""Videolar uchun Cloudflare R2 (S3 bilan mos). R2_* o'zgaruvchilari bo'lmasa, fayl bazada qoladi."""
import os
import uuid

KEYS = ("R2_ENDPOINT", "R2_BUCKET", "R2_ACCESS_KEY", "R2_SECRET_KEY")


def enabled():
    return all(os.environ.get(k) for k in KEYS)


def client():
    import boto3
    from botocore.config import Config
    return boto3.client("s3", endpoint_url=os.environ["R2_ENDPOINT"], region_name="auto",
                        aws_access_key_id=os.environ["R2_ACCESS_KEY"],
                        aws_secret_access_key=os.environ["R2_SECRET_KEY"],
                        config=Config(signature_version="s3v4"))


def max_size():
    return (200 if enabled() else 40) * 1024 * 1024


def save(f):
    key = "videos/" + uuid.uuid4().hex
    client().upload_fileobj(f, os.environ["R2_BUCKET"], key, ExtraArgs={"ContentType": f.content_type})
    return key


def url(key):
    return client().generate_presigned_url("get_object", Params={"Bucket": os.environ["R2_BUCKET"], "Key": key},
                                           ExpiresIn=6 * 3600)


def delete(key):
    client().delete_object(Bucket=os.environ["R2_BUCKET"], Key=key)


MAX_LONG = 2 * 1024 * 1024 * 1024


def put_url(key, content_type):
    return client().generate_presigned_url("put_object", ExpiresIn=6 * 3600,
        Params={"Bucket": os.environ["R2_BUCKET"], "Key": key, "ContentType": content_type})


def size(key):
    return client().head_object(Bucket=os.environ["R2_BUCKET"], Key=key)["ContentLength"]
